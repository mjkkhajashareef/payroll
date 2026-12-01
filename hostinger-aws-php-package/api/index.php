<?php
/**
 * Techno StaffPay ERP — Unified PHP REST API Router for Hostinger / AWS Apache
 * Routes /api/* calls cleanly to MySQL (PDO) with automatic JSON fallback.
 */
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';

$route  = trim((string)($_GET['route'] ?? ''), '/');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$input  = get_json_input();
$pdo    = get_pdo();

function build_capabilities(string $plan): array {
    $rank = plan_rank($plan);
    return [
        'plan' => $plan,
        'rank' => $rank,
        'employeeDirectory' => $rank >= 1,
        'manualAttendance' => $rank >= 1,
        'shiftManagement' => $rank >= 1,
        'basicPayrollAndPayslip' => $rank >= 1,
        'leaveManagement' => $rank >= 2,
        'attendanceCorrections' => $rank >= 2,
        'lateFineAndOvertime' => $rank >= 2,
        'taleemProCsv' => $rank >= 2,
        'biometricIntegration' => $rank >= 3,
        'indianStatutoryPayroll' => $rank >= 3,
        'gpsGeofencedSelfCheckIn' => $rank >= 4,
        'dailyWorkReports' => $rank >= 4,
        'whatsappAlerts' => $rank >= 4,
        'multiBranchSupport' => $rank >= 4,
        'fullSecurityAuditLog' => $rank >= 4,
    ];
}

function map_tenant_row(array $row): array {
    $branches = $row['branches'] ?? null;
    if (!is_array($branches)) {
        $decoded = !empty($row['branches_json']) ? json_decode((string)$row['branches_json'], true) : null;
        $branches = is_array($decoded) && count($decoded) > 0 ? $decoded : ['Main Campus', 'North Wing', 'City Center'];
    }
    return [
        'id' => $row['id'] ?? 'tenant-1',
        'subdomain' => $row['subdomain'] ?? 'payroll.technoevident.tech',
        'brand' => $row['brand'] ?? 'TaleemPro',
        'institutionName' => $row['institution_name'] ?? 'Al-Noor International Academy & Trust',
        'institutionAddress' => $row['institution_address'] ?? '',
        'institutionPhone' => $row['institution_phone'] ?? '',
        'institutionEmail' => $row['institution_email'] ?? '',
        'saasPlan' => $row['saas_plan'] ?? 'Premium',
        'licenseExpiry' => $row['license_expiry'] ?? '2027-03-31',
        'licenseStatus' => $row['license_status'] ?? 'Active',
        'branches' => $branches,
        'geofence' => [
            'enabled' => (bool)($row['geofence_enabled'] ?? 1),
            'latitude' => (float)($row['geofence_lat'] ?? 17.385044),
            'longitude' => (float)($row['geofence_lng'] ?? 78.486671),
            'radiusMeters' => (int)($row['geofence_radius_m'] ?? 250),
            'label' => $row['geofence_label'] ?? 'Main Campus Academic Boundary',
        ],
        'payrollRules' => [
            'pfEnabled' => isset($row['pf_enabled']) ? (bool)$row['pf_enabled'] : true,
            'pfEmployeePercent' => (float)($row['pf_percent'] ?? 12),
            'pfEmployerPercent' => (float)($row['pf_percent'] ?? 12),
            'esicEnabled' => isset($row['esic_enabled']) ? (bool)$row['esic_enabled'] : true,
            'esicPercent' => (float)($row['esic_percent'] ?? 0.75),
            'esicWageCeiling' => (int)($row['esic_ceiling'] ?? 21000),
            'professionalTaxEnabled' => isset($row['pt_enabled']) ? (bool)$row['pt_enabled'] : true,
            'professionalTaxAmount' => (int)($row['pt_amount'] ?? 200),
            'tdsEnabled' => isset($row['tds_enabled']) ? (bool)$row['tds_enabled'] : true,
            'tdsPercent' => (float)($row['tds_percent'] ?? 5),
            'lateGraceMinutes' => (int)($row['late_grace_minutes'] ?? 10),
            'lateFinePerMinute' => (float)($row['late_fine_per_min'] ?? 4),
            'overtimeRateMultiplier' => (float)($row['overtime_multiplier'] ?? 1.5),
            'workingDaysPerMonth' => (int)($row['working_days_month'] ?? 26),
        ],
        'whatsappEnabled' => isset($row['whatsapp_enabled']) ? (bool)$row['whatsapp_enabled'] : true,
    ];
}

function get_tenant_array(?PDO $pdo): array {
    if ($pdo) {
        $row = $pdo->query('SELECT * FROM tenants LIMIT 1')->fetch();
        if ($row) return map_tenant_row($row);
    }
    $store = load_json_store();
    return map_tenant_row($store['tenant']);
}

function create_api_session(?PDO $pdo, array $user): string {
    $token = bin2hex(random_bytes(24));
    $_SESSION['auth_user'] = $user;
    $_SESSION['last_activity'] = time();

    if ($pdo) {
        try {
            $stmt = $pdo->prepare('INSERT INTO api_sessions (token, user_json, last_activity_at) VALUES (?, ?, UTC_TIMESTAMP())');
            $stmt->execute([$token, json_encode($user)]);
            return $token;
        } catch (Throwable $e) {
            // fallback
        }
    }
    $store = load_json_store();
    $store['sessions'][$token] = ['user' => $user, 'last_activity' => time()];
    save_json_store($store);
    return $token;
}

function check_lockout_status(?PDO $pdo, string $lockKey): ?int {
    if ($pdo) {
        $st = $pdo->prepare('SELECT attempts, locked_until FROM login_attempts WHERE attempt_key = ?');
        $st->execute([$lockKey]);
        $lk = $st->fetch();
        if ($lk && !empty($lk['locked_until']) && strtotime((string)$lk['locked_until']) > time()) {
            return strtotime((string)$lk['locked_until']) - time();
        }
        return null;
    }
    $store = load_json_store();
    $rec = $store['login_attempts'][$lockKey] ?? null;
    if ($rec && !empty($rec['locked_until']) && (int)$rec['locked_until'] > time()) {
        return (int)$rec['locked_until'] - time();
    }
    return null;
}

function record_login_failure(?PDO $pdo, string $lockKey): array {
    if ($pdo) {
        $st = $pdo->prepare('SELECT attempts FROM login_attempts WHERE attempt_key = ?');
        $st->execute([$lockKey]);
        $attempts = ((int)($st->fetchColumn() ?: 0)) + 1;
        $lockedUntil = $attempts >= MAX_LOGIN_ATTEMPTS ? gmdate('Y-m-d H:i:s', time() + LOCKOUT_SECONDS) : null;
        $pdo->prepare('INSERT INTO login_attempts (attempt_key, attempts, locked_until, last_attempt_at) VALUES (?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE attempts = VALUES(attempts), locked_until = VALUES(locked_until), last_attempt_at = UTC_TIMESTAMP()')
            ->execute([$lockKey, $attempts, $lockedUntil]);
        return ['locked' => $attempts >= MAX_LOGIN_ATTEMPTS, 'remaining' => max(0, MAX_LOGIN_ATTEMPTS - $attempts)];
    }
    $store = load_json_store();
    $attempts = ((int)($store['login_attempts'][$lockKey]['attempts'] ?? 0)) + 1;
    $store['login_attempts'][$lockKey] = [
        'attempts' => $attempts,
        'locked_until' => $attempts >= MAX_LOGIN_ATTEMPTS ? time() + LOCKOUT_SECONDS : null,
    ];
    save_json_store($store);
    return ['locked' => $attempts >= MAX_LOGIN_ATTEMPTS, 'remaining' => max(0, MAX_LOGIN_ATTEMPTS - $attempts)];
}

function clear_login_failures(?PDO $pdo, string $lockKey): void {
    if ($pdo) {
        $pdo->prepare('DELETE FROM login_attempts WHERE attempt_key = ?')->execute([$lockKey]);
        return;
    }
    $store = load_json_store();
    unset($store['login_attempts'][$lockKey]);
    save_json_store($store);
}

function require_authority(array $user): void {
    if (($user['portal'] ?? '') !== 'user') {
        json_response(['error' => 'Authorities portal access required.'], 403);
    }
}

function time_to_minutes(string $hhmm): int {
    $parts = explode(':', $hhmm);
    if (count($parts) < 2) return 0;
    return ((int)$parts[0]) * 60 + ((int)$parts[1]);
}

function compute_attendance_metrics(?string $signIn, ?string $signOut, ?array $shift, int $breakMinutes = 0): array {
    if (!$signIn) {
        return ['workingMinutes' => 0, 'lateMinutes' => 0, 'overtimeMinutes' => 0, 'status' => 'Absent'];
    }
    $startMins = time_to_minutes((string)($shift['start_time'] ?? $shift['startTime'] ?? '09:00'));
    $endMins   = time_to_minutes((string)($shift['end_time'] ?? $shift['endTime'] ?? '17:00'));
    $grace     = (int)($shift['grace_minutes'] ?? $shift['graceMinutes'] ?? 10);
    $halfHours = (float)($shift['half_day_hours'] ?? $shift['halfDayHours'] ?? 4.0);

    $inMins = time_to_minutes($signIn);
    $lateMinutes = ($inMins > ($startMins + $grace)) ? ($inMins - $startMins) : 0;

    $workingMinutes = 0;
    $overtimeMinutes = 0;
    if ($signOut) {
        $outMins = time_to_minutes($signOut);
        $workingMinutes = max(0, $outMins - $inMins - $breakMinutes);
        if ($outMins > $endMins) {
            $overtimeMinutes = $outMins - $endMins;
        }
    }
    $status = $lateMinutes > 0 ? 'Late' : 'Present';
    if ($signOut && $workingMinutes < (int)round($halfHours * 60)) {
        $status = 'Half Day';
    }
    return [
        'workingMinutes' => $workingMinutes,
        'lateMinutes' => $lateMinutes,
        'overtimeMinutes' => $overtimeMinutes,
        'status' => $status,
    ];
}

function haversine_meters(float $lat1, float $lon1, float $lat2, float $lon2): int {
    $r = 6371000.0;
    $dLat = deg2rad($lat2 - $lat1);
    $dLon = deg2rad($lon2 - $lon1);
    $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * (sin($dLon / 2) ** 2);
    return (int)round($r * 2 * atan2(sqrt($a), sqrt(1 - $a)));
}

function unsanitize_csv_val(string $v): string {
    $v = trim($v);
    if (strlen($v) > 1 && $v[0] === "'" && in_array($v[1], ['=', '+', '-', '@', "\t", "\r"], true)) {
        return substr($v, 1);
    }
    return $v;
}

function parse_universal_punch_lines(string $rawText): array {
    $results = [];
    $lines = array_values(array_filter(array_map('trim', preg_split('/\r?\n/', $rawText)), static fn($l) => $l !== '' && !str_starts_with($l, '#')));
    foreach ($lines as $line) {
        if (preg_match('/^(biometric|emp|user|id|pin|enroll)/i', $line) && preg_match('/(date|time|punch)/i', $line)) {
            continue;
        }
        $parts = str_contains($line, ',')
            ? array_map(static fn($s) => unsanitize_csv_val($s), explode(',', $line))
            : array_map(static fn($s) => unsanitize_csv_val($s), preg_split('/[\t;]+|\s{2,}|\s+/', $line));
        if (count($parts) < 2) continue;

        $bioId = ltrim($parts[0], '0');
        if ($bioId === '') $bioId = $parts[0];
        $dateStr = '';
        $timeStr = '';

        for ($i = 1; $i < count($parts); $i++) {
            $tok = $parts[$i];
            if (preg_match('/^(\d{4}-\d{2}-\d{2})[T\s]+(\d{2}:\d{2})(?::\d{2})?/', $tok, $m)) {
                $dateStr = $m[1];
                $timeStr = $m[2];
                break;
            }
            if (preg_match('/^(\d{4}-\d{2}-\d{2})$/', $tok, $m)) {
                $dateStr = $m[1];
                continue;
            }
            if (preg_match('/^(\d{2})[-\/](\d{2})[-\/](\d{4})$/', $tok, $m)) {
                $dateStr = "{$m[3]}-{$m[2]}-{$m[1]}";
                continue;
            }
            if ($timeStr === '' && preg_match('/^(\d{1,2}:\d{2})(?::\d{2})?/', $tok, $m)) {
                [$hh, $mm] = explode(':', $m[1]);
                $timeStr = str_pad($hh, 2, '0', STR_PAD_LEFT) . ':' . $mm;
            }
        }

        if ($bioId !== '' && $dateStr !== '' && $timeStr !== '') {
            $results[] = ['biometricId' => $bioId, 'date' => $dateStr, 'time' => $timeStr];
        }
    }
    return $results;
}

function map_employee_row(array $e): array {
    return [
        'id' => $e['id'],
        'employeeId' => $e['employee_id'] ?? $e['employeeId'],
        'name' => $e['name'],
        'guardianName' => $e['guardian_name'] ?? $e['guardianName'] ?? '',
        'gender' => $e['gender'] ?? 'Male',
        'phone' => $e['phone'] ?? '',
        'email' => $e['email'] ?? '',
        'department' => $e['department'] ?? 'General',
        'designation' => $e['designation'] ?? 'Staff',
        'branch' => $e['branch'] ?? 'Main Campus',
        'shiftId' => $e['shift_id'] ?? $e['shiftId'] ?? 'shift-morning',
        'monthlySalary' => (float)($e['monthly_salary'] ?? $e['monthlySalary'] ?? 0),
        'biometricId' => $e['biometric_id'] ?? $e['biometricId'] ?? '',
        'bankName' => $e['bank_name'] ?? $e['bankName'] ?? '',
        'accountNo' => $e['account_no'] ?? $e['accountNo'] ?? '',
        'ifsc' => $e['ifsc'] ?? '',
        'pan' => $e['pan'] ?? '',
        'uan' => $e['uan'] ?? '',
        'academicYear' => $e['academic_year'] ?? $e['academicYear'] ?? '2026-2027',
        'status' => $e['status'] ?? 'Active',
        'joinedDate' => $e['joined_date'] ?? $e['joinedDate'] ?? gmdate('Y-m-d'),
    ];
}

function map_shift_row(array $s): array {
    return [
        'id' => $s['id'],
        'name' => $s['name'],
        'code' => $s['code'],
        'startTime' => $s['start_time'] ?? $s['startTime'],
        'endTime' => $s['end_time'] ?? $s['endTime'],
        'graceMinutes' => (int)($s['grace_minutes'] ?? $s['graceMinutes'] ?? 10),
        'breakMinutes' => (int)($s['break_minutes'] ?? $s['breakMinutes'] ?? 30),
        'halfDayHours' => (float)($s['half_day_hours'] ?? $s['halfDayHours'] ?? 4),
        'fullDayHours' => (float)($s['full_day_hours'] ?? $s['fullDayHours'] ?? 8),
        'branch' => $s['branch'] ?? 'Main Campus',
    ];
}

function map_device_row(array $d): array {
    return [
        'id' => $d['id'],
        'deviceName' => $d['device_name'] ?? $d['deviceName'],
        'serialNumber' => $d['serial_number'] ?? $d['serialNumber'],
        'brand' => $d['brand'] ?? 'eSSL',
        'model' => $d['model'] ?? '',
        'branch' => $d['branch'] ?? 'Main Campus',
        'location' => $d['location'] ?? '',
        'pushToken' => $d['push_token'] ?? $d['pushToken'],
        'lastSyncAt' => $d['last_sync_at'] ?? $d['lastSyncAt'] ?? null,
        'status' => $d['status'] ?? 'Online',
        'totalPunchesSynced' => (int)($d['total_punches_synced'] ?? $d['totalPunchesSynced'] ?? 0),
    ];
}

function build_pdo_payroll_runs(PDO $pdo, ?string $scopedEmpId = null): array {
    $runs = $pdo->query('SELECT * FROM payroll_runs ORDER BY month DESC')->fetchAll();
    $empRows = $pdo->query('SELECT employee_id, name, department, designation, branch, bank_name, account_no, ifsc, pan, uan, monthly_salary FROM employees')->fetchAll();
    $empMap = [];
    foreach ($empRows as $er) {
        $empMap[$er['employee_id']] = $er;
    }

    $stmt = $pdo->prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ?');
    $out = [];
    foreach ($runs as $r) {
        $stmt->execute([$r['id']]);
        $itemRows = $stmt->fetchAll();
        $items = [];
        foreach ($itemRows as $it) {
            if ($scopedEmpId !== null && $it['employee_id'] !== $scopedEmpId) {
                continue;
            }
            $emp = $empMap[$it['employee_id']] ?? [];
            $items[] = [
                'employeeId' => $it['employee_id'],
                'employeeName' => $emp['name'] ?? $it['employee_id'],
                'department' => $emp['department'] ?? '',
                'designation' => $emp['designation'] ?? '',
                'branch' => $emp['branch'] ?? 'Main Campus',
                'bankName' => $emp['bank_name'] ?? '',
                'accountNo' => $emp['account_no'] ?? '',
                'ifsc' => $emp['ifsc'] ?? '',
                'pan' => $emp['pan'] ?? '',
                'uan' => $emp['uan'] ?? '',
                'baseMonthlySalary' => (float)($emp['monthly_salary'] ?? 0),
                'presentDays' => (float)$it['present_days'],
                'absentDays' => (float)$it['absent_days'],
                'leaveDays' => (float)$it['leave_days'],
                'lateMinutes' => (int)($it['late_minutes'] ?? 0),
                'overtimeMinutes' => (int)($it['overtime_minutes'] ?? 0),
                'earnedBasic' => (float)$it['earned_basic'],
                'overtimePay' => (float)$it['overtime_pay'],
                'bonusAllowance' => (float)$it['bonus_allowance'],
                'lateFineDeduction' => (float)$it['late_fine'],
                'advanceLoanDeduction' => (float)$it['advance_deduction'],
                'pfDeduction' => (float)$it['pf_deduction'],
                'esicDeduction' => (float)$it['esic_deduction'],
                'professionalTax' => (float)$it['professional_tax'],
                'tdsDeduction' => (float)$it['tds_deduction'],
                'grossEarnings' => (float)$it['gross_earnings'],
                'totalDeductions' => (float)$it['total_deductions'],
                'netPayable' => (float)$it['net_payable'],
            ];
        }
        $out[] = [
            'id' => $r['id'],
            'month' => $r['month'],
            'academicYear' => $r['academic_year'],
            'status' => $r['status'],
            'generatedBy' => $r['generated_by'],
            'generatedAt' => $r['generated_at'],
            'reviewedBy' => $r['reviewed_by'] ?? null,
            'approvedBy' => $r['approved_by'] ?? null,
            'approvedAt' => $r['approved_at'] ?? null,
            'totalGross' => (float)$r['total_gross'],
            'totalDeductions' => (float)$r['total_deductions'],
            'totalNetPayable' => (float)$r['total_net_payable'],
            'items' => $items,
        ];
    }
    return $out;
}

// =========================================================================
// PUBLIC ROUTES
// =========================================================================

// 1. Public Brand Endpoint
if ($route === 'public/brand' && $method === 'GET') {
    $t = get_tenant_array($pdo);
    json_response([
        'brand' => $t['brand'],
        'subdomain' => $t['subdomain'],
        'institutionName' => $t['institutionName'],
    ]);
}

// 2. Authorities Login (/api/auth/user-login)
if ($route === 'auth/user-login' && $method === 'POST') {
    $username = trim((string)($input['username'] ?? ''));
    $password = (string)($input['password'] ?? '');
    if ($username === '' || $password === '') {
        json_response(['error' => 'Username and password are required.'], 400);
    }

    $lockKey = 'user:' . strtolower($username);
    $remLock = check_lockout_status($pdo, $lockKey);
    if ($remLock !== null) {
        $mins = (int)ceil($remLock / 60);
        json_response(['error' => "Account temporarily locked due to 5 failed attempts. Try again in {$mins} minute(s)."], 429);
    }

    $found = null;
    if ($pdo) {
        $uStmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1 LIMIT 1');
        $uStmt->execute([$username]);
        $found = $uStmt->fetch();
    } else {
        $store = load_json_store();
        foreach ($store['users'] as $u) {
            if (strcasecmp($u['username'], $username) === 0 && !empty($u['active'])) {
                $found = $u;
                break;
            }
        }
    }

    $verified = $found && (
        password_verify($password, $found['password_hash']) ||
        hash_equals(hash('sha256', $password), $found['password_hash'])
    );

    if (!$verified) {
        $fail = record_login_failure($pdo, $lockKey);
        write_audit_log($username, 'unknown', 'LOGIN_FAILED', 'Auth', $fail['locked'] ? "Brute-force lockout triggered for {$username}" : "Invalid authority credentials ({$fail['remaining']} left)", $fail['locked'] ? 'Critical' : 'Warning');
        json_response([
            'error' => $fail['locked']
                ? 'Too many failed login attempts. Account locked for 15 minutes.'
                : "Invalid username or password. {$fail['remaining']} attempt(s) remaining before 15-minute lockout.",
        ], $fail['locked'] ? 429 : 401);
    }

    clear_login_failures($pdo, $lockKey);
    if ($pdo) {
        $pdo->prepare('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?')->execute([$found['id']]);
    } else {
        $store = load_json_store();
        foreach ($store['users'] as &$su) {
            if ($su['id'] === $found['id']) $su['last_login_at'] = gmdate('c');
        }
        save_json_store($store);
    }

    $authUser = [
        'id' => $found['id'],
        'username' => $found['username'],
        'displayName' => $found['display_name'],
        'role' => $found['role'],
        'portal' => 'user',
        'branch' => $found['branch'] ?? 'Main Campus',
    ];
    $token = create_api_session($pdo, $authUser);
    write_audit_log($found['username'], $found['role'], 'LOGIN_SUCCESS', 'Auth', "Authority portal login ({$found['role']})", 'Info');
    json_response(['token' => $token, 'user' => $authUser, 'tenant' => get_tenant_array($pdo)]);
}

// 3. Employee Self-Service Login (/api/auth/staff-login)
if ($route === 'auth/staff-login' && $method === 'POST') {
    $empId = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $cred  = trim((string)($input['credential'] ?? ''));
    if ($empId === '' || $cred === '') {
        json_response(['error' => 'Employee ID and Mobile / PIN are required.'], 400);
    }

    $lockKey = 'login:' . strtolower($empId);
    $remLock = check_lockout_status($pdo, $lockKey);
    if ($remLock !== null) {
        $mins = (int)ceil($remLock / 60);
        json_response(['error' => "Self-service login locked for {$mins} minute(s) after 5 failed attempts."], 429);
    }

    $emp = null;
    if ($pdo) {
        $stmt = $pdo->prepare('SELECT * FROM employees WHERE UPPER(employee_id) = ? AND status = "Active" LIMIT 1');
        $stmt->execute([$empId]);
        $emp = $stmt->fetch();
    } else {
        $store = load_json_store();
        foreach ($store['employees'] as $e) {
            if (strtoupper($e['employee_id'] ?? $e['employeeId'] ?? '') === $empId && ($e['status'] ?? 'Active') === 'Active') {
                $emp = $e;
                break;
            }
        }
    }

    $validPinHash = $emp && !empty($emp['portal_pin_hash']) && password_verify($cred, $emp['portal_pin_hash']);
    $validPlainPin = $emp && !empty($emp['portalPin']) && hash_equals((string)$emp['portalPin'], $cred);
    $validPhoneLast4 = $emp && !empty($emp['phone']) && strlen($emp['phone']) >= 4 && hash_equals(substr((string)$emp['phone'], -4), $cred);
    $valid = $emp && (($emp['phone'] ?? '') === $cred || $validPinHash || $validPlainPin || $validPhoneLast4);

    if (!$valid) {
        $fail = record_login_failure($pdo, $lockKey);
        write_audit_log($empId, 'employee', 'STAFF_LOGIN_FAILED', 'Auth', 'Invalid self-service credentials', $fail['locked'] ? 'Critical' : 'Warning');
        json_response([
            'error' => $fail['locked']
                ? 'Too many failed attempts. Self-service login locked for 15 minutes.'
                : "Invalid Employee ID or Mobile/PIN. {$fail['remaining']} attempt(s) remaining.",
        ], $fail['locked'] ? 429 : 401);
    }

    clear_login_failures($pdo, $lockKey);
    $authUser = [
        'id' => $emp['id'],
        'username' => $emp['employee_id'] ?? $emp['employeeId'],
        'displayName' => $emp['name'],
        'role' => 'employee',
        'portal' => 'login',
        'employeeId' => $emp['employee_id'] ?? $emp['employeeId'],
        'department' => $emp['department'] ?? '',
        'designation' => $emp['designation'] ?? '',
        'branch' => $emp['branch'] ?? 'Main Campus',
    ];
    $token = create_api_session($pdo, $authUser);
    write_audit_log($authUser['employeeId'], 'employee', 'STAFF_LOGIN_SUCCESS', 'SelfService', "Employee self-service login ({$emp['name']})", 'Info');
    json_response(['token' => $token, 'user' => $authUser, 'tenant' => get_tenant_array($pdo)]);
}

// 4. Forgot Password
if ($route === 'auth/forgot-password' && $method === 'POST') {
    $username = trim((string)($input['username'] ?? ''));
    if ($username === '') {
        json_response(['error' => 'Please provide your username.'], 400);
    }
    write_audit_log($username, 'unknown', 'PASSWORD_RESET_REQUESTED', 'Auth', "Password reset ticket logged for username \"{$username}\". Super Admin (Nazim) notified.", 'Warning');
    json_response(['message' => 'Password reset request logged securely. Please contact your Super Admin (Nazim) or Techno Evident support.']);
}

// 5. Logout
if ($route === 'auth/logout' && $method === 'POST') {
    $token = get_bearer_token();
    if ($token) {
        if ($pdo) {
            try {
                $pdo->prepare('DELETE FROM api_sessions WHERE token = ?')->execute([$token]);
            } catch (Throwable $e) {
                // ignore
            }
        } else {
            $store = load_json_store();
            unset($store['sessions'][$token]);
            save_json_store($store);
        }
    }
    session_unset();
    session_destroy();
    json_response(['ok' => true]);
}

// =========================================================================
// AUTHENTICATED ROUTES (30-min Idle Timeout Enforced)
// =========================================================================
$user = enforce_idle_session();

if ($route === 'auth/me' && $method === 'GET') {
    json_response(['user' => $user, 'tenant' => get_tenant_array($pdo)]);
}

// Bootstrap All Data (Role & Plan Scoped)
if ($route === 'bootstrap' && $method === 'GET') {
    $tenant = get_tenant_array($pdo);
    $caps   = build_capabilities($tenant['saasPlan']);

    if ($pdo) {
        $shifts = array_map('map_shift_row', $pdo->query('SELECT * FROM shifts')->fetchAll());
        $empRaw = $pdo->query('SELECT * FROM employees ORDER BY employee_id ASC')->fetchAll();
        $empById = [];
        foreach ($empRaw as $er) {
            $empById[$er['employee_id']] = $er;
        }

        if (($user['portal'] ?? '') === 'login' && !empty($user['employeeId'])) {
            $empId = (string)$user['employeeId'];
            $empRow = $empById[$empId] ?? null;

            $attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE employee_id = ? ORDER BY attendance_date DESC LIMIT 120');
            $attStmt->execute([$empId]);
            $attendance = array_map(static function ($a) use ($empRow) {
                return [
                    'id' => $a['id'],
                    'employeeId' => $a['employee_id'],
                    'employeeName' => $empRow['name'] ?? $a['employee_id'],
                    'biometricId' => $empRow['biometric_id'] ?? '',
                    'branch' => $empRow['branch'] ?? 'Main Campus',
                    'date' => $a['attendance_date'],
                    'shiftId' => $a['shift_id'] ?? '',
                    'signIn' => $a['sign_in'],
                    'signOut' => $a['sign_out'],
                    'breakMinutes' => (int)$a['break_minutes'],
                    'breakActiveSince' => $a['break_active_since'] ?? null,
                    'workingMinutes' => (int)$a['working_minutes'],
                    'lateMinutes' => (int)$a['late_minutes'],
                    'overtimeMinutes' => (int)$a['overtime_minutes'],
                    'status' => $a['status'],
                    'source' => $a['source'],
                    'deviceSerial' => $a['device_serial'] ?? null,
                ];
            }, $attStmt->fetchAll());

            $lvStmt = $pdo->prepare('SELECT * FROM leave_requests WHERE employee_id = ? ORDER BY applied_at DESC');
            $lvStmt->execute([$empId]);
            $leaves = array_map(static fn($l) => [
                'id' => $l['id'],
                'employeeId' => $l['employee_id'],
                'employeeName' => $empRow['name'] ?? $l['employee_id'],
                'department' => $empRow['department'] ?? '',
                'leaveType' => $l['leave_type'],
                'fromDate' => $l['from_date'],
                'toDate' => $l['to_date'],
                'days' => (int)$l['days'],
                'reason' => $l['reason'],
                'status' => $l['status'],
                'appliedAt' => $l['applied_at'],
                'reviewedBy' => $l['reviewed_by'] ?? null,
                'reviewedAt' => $l['reviewed_at'] ?? null,
            ], $lvStmt->fetchAll());

            $workReports = [];
            if ($caps['dailyWorkReports']) {
                $wrStmt = $pdo->prepare('SELECT * FROM work_reports WHERE employee_id = ? ORDER BY submitted_at DESC');
                $wrStmt->execute([$empId]);
                $workReports = array_map(static fn($w) => [
                    'id' => $w['id'],
                    'employeeId' => $w['employee_id'],
                    'employeeName' => $empRow['name'] ?? $w['employee_id'],
                    'department' => $empRow['department'] ?? '',
                    'date' => $w['report_date'],
                    'summary' => $w['summary'],
                    'tasksCompleted' => $w['tasks_completed'],
                    'hoursSpent' => (float)$w['hours_spent'],
                    'submittedAt' => $w['submitted_at'],
                ], $wrStmt->fetchAll());
            }

            json_response([
                'tenant' => $tenant,
                'capabilities' => $caps,
                'employee' => $empRow ? map_employee_row($empRow) : null,
                'shifts' => $shifts,
                'attendance' => $attendance,
                'leaves' => $leaves,
                'workReports' => $workReports,
                'payrollRuns' => build_pdo_payroll_runs($pdo, $empId),
            ]);
        }

        $employees = array_map('map_employee_row', $empRaw);
        $devices = $caps['biometricIntegration']
            ? array_map('map_device_row', $pdo->query('SELECT * FROM biometric_devices')->fetchAll())
            : [];

        $attendance = array_map(static function ($a) use ($empById) {
            $er = $empById[$a['employee_id']] ?? [];
            return [
                'id' => $a['id'],
                'employeeId' => $a['employee_id'],
                'employeeName' => $er['name'] ?? $a['employee_id'],
                'biometricId' => $er['biometric_id'] ?? '',
                'branch' => $er['branch'] ?? 'Main Campus',
                'date' => $a['attendance_date'],
                'shiftId' => $a['shift_id'] ?? '',
                'signIn' => $a['sign_in'],
                'signOut' => $a['sign_out'],
                'breakMinutes' => (int)$a['break_minutes'],
                'breakActiveSince' => $a['break_active_since'] ?? null,
                'workingMinutes' => (int)$a['working_minutes'],
                'lateMinutes' => (int)$a['late_minutes'],
                'overtimeMinutes' => (int)$a['overtime_minutes'],
                'status' => $a['status'],
                'source' => $a['source'],
                'deviceSerial' => $a['device_serial'] ?? null,
            ];
        }, $pdo->query('SELECT * FROM attendance_logs ORDER BY attendance_date DESC LIMIT 250')->fetchAll());

        $corrections = [];
        if ($caps['attendanceCorrections']) {
            $corRows = $pdo->query('SELECT c.*, a.attendance_date FROM attendance_corrections c LEFT JOIN attendance_logs a ON c.attendance_id = a.id ORDER BY c.corrected_at DESC LIMIT 100')->fetchAll();
            $corrections = array_map(static fn($c) => [
                'id' => $c['id'],
                'attendanceId' => $c['attendance_id'],
                'employeeId' => $c['employee_id'],
                'employeeName' => $empById[$c['employee_id']]['name'] ?? $c['employee_id'],
                'date' => $c['attendance_date'] ?? '',
                'oldSignIn' => $c['old_sign_in'],
                'oldSignOut' => $c['old_sign_out'],
                'newSignIn' => $c['new_sign_in'],
                'newSignOut' => $c['new_sign_out'],
                'reason' => $c['reason'],
                'correctedBy' => $c['corrected_by'],
                'correctedAt' => $c['corrected_at'],
            ], $corRows);
        }

        $leaves = [];
        if ($caps['leaveManagement']) {
            $leaves = array_map(static fn($l) => [
                'id' => $l['id'],
                'employeeId' => $l['employee_id'],
                'employeeName' => $empById[$l['employee_id']]['name'] ?? $l['employee_id'],
                'department' => $empById[$l['employee_id']]['department'] ?? '',
                'leaveType' => $l['leave_type'],
                'fromDate' => $l['from_date'],
                'toDate' => $l['to_date'],
                'days' => (int)$l['days'],
                'reason' => $l['reason'],
                'status' => $l['status'],
                'appliedAt' => $l['applied_at'],
                'reviewedBy' => $l['reviewed_by'] ?? null,
                'reviewedAt' => $l['reviewed_at'] ?? null,
            ], $pdo->query('SELECT * FROM leave_requests ORDER BY applied_at DESC LIMIT 150')->fetchAll());
        }

        $workReports = [];
        if ($caps['dailyWorkReports']) {
            $workReports = array_map(static fn($w) => [
                'id' => $w['id'],
                'employeeId' => $w['employee_id'],
                'employeeName' => $empById[$w['employee_id']]['name'] ?? $w['employee_id'],
                'department' => $empById[$w['employee_id']]['department'] ?? '',
                'date' => $w['report_date'],
                'summary' => $w['summary'],
                'tasksCompleted' => $w['tasks_completed'],
                'hoursSpent' => (float)$w['hours_spent'],
                'submittedAt' => $w['submitted_at'],
            ], $pdo->query('SELECT * FROM work_reports ORDER BY submitted_at DESC LIMIT 150')->fetchAll());
        }

        $auditLogs = array_map(static fn($l) => [
            'id' => $l['id'],
            'timestamp' => $l['timestamp'],
            'actor' => $l['actor'],
            'role' => $l['role'],
            'action' => $l['action'],
            'module' => $l['module'],
            'ipAddress' => $l['ip_address'],
            'details' => $l['details'],
            'severity' => $l['severity'],
        ], $pdo->query('SELECT * FROM security_audit_logs ORDER BY timestamp DESC LIMIT 250')->fetchAll());

        $staffAccounts = ($user['role'] === 'vendor' || $user['role'] === 'super_admin')
            ? array_map(static fn($u) => [
                'id' => $u['id'],
                'username' => $u['username'],
                'displayName' => $u['display_name'],
                'role' => $u['role'],
                'branch' => $u['branch'],
                'active' => (bool)$u['active'],
                'lastLoginAt' => $u['last_login_at'],
            ], $pdo->query('SELECT id, username, display_name, role, branch, active, last_login_at FROM users')->fetchAll())
            : [];

        json_response([
            'tenant' => $tenant,
            'capabilities' => $caps,
            'shifts' => $shifts,
            'employees' => $employees,
            'devices' => $devices,
            'attendance' => $attendance,
            'corrections' => $corrections,
            'leaves' => $leaves,
            'workReports' => $workReports,
            'payrollRuns' => build_pdo_payroll_runs($pdo),
            'auditLogs' => $auditLogs,
            'staffAccounts' => $staffAccounts,
        ]);
    }

    // JSON Fallback Bootstrap
    $store = load_json_store();
    $mappedEmps = array_map('map_employee_row', $store['employees']);
    if (($user['portal'] ?? '') === 'login' && !empty($user['employeeId'])) {
        $empId = (string)$user['employeeId'];
        $foundEmp = null;
        foreach ($mappedEmps as $e) {
            if ($e['employeeId'] === $empId) {
                $foundEmp = $e;
                break;
            }
        }
        json_response([
            'tenant' => $tenant,
            'capabilities' => $caps,
            'employee' => $foundEmp,
            'shifts' => array_map('map_shift_row', $store['shifts']),
            'attendance' => array_values(array_filter($store['attendance'], static fn($a) => ($a['employeeId'] ?? '') === $empId)),
            'leaves' => array_values(array_filter($store['leaves'], static fn($l) => ($l['employeeId'] ?? '') === $empId)),
            'workReports' => $caps['dailyWorkReports'] ? array_values(array_filter($store['work_reports'], static fn($w) => ($w['employeeId'] ?? '') === $empId)) : [],
            'payrollRuns' => array_map(static function ($run) use ($empId) {
                $run['items'] = array_values(array_filter($run['items'] ?? [], static fn($i) => ($i['employeeId'] ?? '') === $empId));
                return $run;
            }, $store['payroll_runs']),
        ]);
    }
    json_response([
        'tenant' => $tenant,
        'capabilities' => $caps,
        'shifts' => array_map('map_shift_row', $store['shifts']),
        'employees' => $mappedEmps,
        'devices' => $caps['biometricIntegration'] ? array_map('map_device_row', $store['devices']) : [],
        'attendance' => $store['attendance'],
        'corrections' => $caps['attendanceCorrections'] ? $store['corrections'] : [],
        'leaves' => $caps['leaveManagement'] ? $store['leaves'] : [],
        'workReports' => $caps['dailyWorkReports'] ? $store['work_reports'] : [],
        'payrollRuns' => $store['payroll_runs'],
        'auditLogs' => $store['audit_logs'],
        'staffAccounts' => ($user['role'] === 'vendor' || $user['role'] === 'super_admin')
            ? array_map(static fn($u) => [
                'id' => $u['id'], 'username' => $u['username'], 'displayName' => $u['display_name'],
                'role' => $u['role'], 'branch' => $u['branch'], 'active' => (bool)$u['active'],
                'lastLoginAt' => $u['last_login_at'] ?? null,
            ], $store['users'])
            : [],
    ]);
}

// =========================================================================
// SUPREME VENDOR: PUT /api/tenant
// =========================================================================
if ($route === 'tenant' && $method === 'PUT') {
    require_authority($user);
    if ($user['role'] !== 'vendor') {
        json_response(['error' => 'Only Supreme Vendor Admin can modify licensing & SaaS plans.'], 403);
    }
    if ($pdo) {
        $pdo->prepare('UPDATE tenants SET brand = COALESCE(?, brand), saas_plan = COALESCE(?, saas_plan), subdomain = COALESCE(?, subdomain), license_expiry = COALESCE(?, license_expiry), license_status = COALESCE(?, license_status) WHERE id = "tenant-1"')
            ->execute([$input['brand'] ?? null, $input['saasPlan'] ?? null, $input['subdomain'] ?? null, $input['licenseExpiry'] ?? null, $input['licenseStatus'] ?? null]);
        if (!empty($input['nazimUsername']) && trim((string)$input['nazimUsername']) !== '') {
            $pdo->prepare('UPDATE users SET username = ? WHERE role = "super_admin"')->execute([trim((string)$input['nazimUsername'])]);
        }
        if (!empty($input['nazimDisplayName']) && trim((string)$input['nazimDisplayName']) !== '') {
            $pdo->prepare('UPDATE users SET display_name = ? WHERE role = "super_admin"')->execute([trim((string)$input['nazimDisplayName'])]);
        }
        if (!empty($input['nazimNewPassword']) && strlen(trim((string)$input['nazimNewPassword'])) >= 6) {
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE role = "super_admin"')
                ->execute([password_hash(trim((string)$input['nazimNewPassword']), PASSWORD_BCRYPT)]);
        }
    } else {
        $store = load_json_store();
        foreach (['brand' => 'brand', 'saasPlan' => 'saas_plan', 'subdomain' => 'subdomain', 'licenseExpiry' => 'license_expiry', 'licenseStatus' => 'license_status'] as $inKey => $dbKey) {
            if (!empty($input[$inKey])) $store['tenant'][$dbKey] = $input[$inKey];
        }
        foreach ($store['users'] as &$su) {
            if ($su['role'] === 'super_admin') {
                if (!empty($input['nazimUsername'])) $su['username'] = trim((string)$input['nazimUsername']);
                if (!empty($input['nazimDisplayName'])) $su['display_name'] = trim((string)$input['nazimDisplayName']);
                if (!empty($input['nazimNewPassword']) && strlen(trim((string)$input['nazimNewPassword'])) >= 6) {
                    $su['password_hash'] = password_hash(trim((string)$input['nazimNewPassword']), PASSWORD_BCRYPT);
                }
            }
        }
        save_json_store($store);
    }
    $t = get_tenant_array($pdo);
    write_audit_log($user['username'], $user['role'], 'TENANT_PLAN_UPDATED', 'Supreme Vendor', "Plan={$t['saasPlan']}, Brand={$t['brand']}, Subdomain={$t['subdomain']}", 'Warning');
    json_response(['tenant' => $t, 'capabilities' => build_capabilities($t['saasPlan'])]);
}

// =========================================================================
// SETTINGS: PUT /api/settings
// =========================================================================
if ($route === 'settings' && $method === 'PUT') {
    require_authority($user);
    if ($user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
        json_response(['error' => 'Super Admin (Nazim) privileges required.'], 403);
    }
    $cur = get_tenant_array($pdo);
    $instName  = $input['institutionName'] ?? $cur['institutionName'];
    $instAddr  = $input['institutionAddress'] ?? $cur['institutionAddress'];
    $instPhone = $input['institutionPhone'] ?? $cur['institutionPhone'];
    $instEmail = $input['institutionEmail'] ?? $cur['institutionEmail'];
    $branches  = (isset($input['branches']) && is_array($input['branches'])) ? array_values(array_filter(array_map('trim', $input['branches']))) : $cur['branches'];
    $geo       = array_merge($cur['geofence'], is_array($input['geofence'] ?? null) ? $input['geofence'] : []);
    $rules     = array_merge($cur['payrollRules'], is_array($input['payrollRules'] ?? null) ? $input['payrollRules'] : []);
    $wa        = isset($input['whatsappEnabled']) ? (bool)$input['whatsappEnabled'] : $cur['whatsappEnabled'];

    if ($pdo) {
        $pdo->prepare('UPDATE tenants SET institution_name = ?, institution_address = ?, institution_phone = ?, institution_email = ?, branches_json = ?, geofence_enabled = ?, geofence_lat = ?, geofence_lng = ?, geofence_radius_m = ?, geofence_label = ?, pf_enabled = ?, pf_percent = ?, esic_enabled = ?, esic_percent = ?, esic_ceiling = ?, pt_enabled = ?, pt_amount = ?, tds_enabled = ?, tds_percent = ?, late_grace_minutes = ?, late_fine_per_min = ?, overtime_multiplier = ?, working_days_month = ?, whatsapp_enabled = ? WHERE id = "tenant-1"')
            ->execute([
                $instName, $instAddr, $instPhone, $instEmail, json_encode($branches),
                !empty($geo['enabled']) ? 1 : 0, (float)$geo['latitude'], (float)$geo['longitude'], (int)$geo['radiusMeters'], (string)($geo['label'] ?? 'Main Campus'),
                !empty($rules['pfEnabled']) ? 1 : 0, (float)$rules['pfEmployeePercent'],
                !empty($rules['esicEnabled']) ? 1 : 0, (float)$rules['esicPercent'], (int)$rules['esicWageCeiling'],
                !empty($rules['professionalTaxEnabled']) ? 1 : 0, (int)$rules['professionalTaxAmount'],
                !empty($rules['tdsEnabled']) ? 1 : 0, (float)$rules['tdsPercent'],
                (int)($rules['lateGraceMinutes'] ?? 10), (float)$rules['lateFinePerMinute'],
                (float)$rules['overtimeRateMultiplier'], (int)$rules['workingDaysPerMonth'],
                $wa ? 1 : 0,
            ]);
    } else {
        $store = load_json_store();
        $store['tenant']['institution_name'] = $instName;
        $store['tenant']['institution_address'] = $instAddr;
        $store['tenant']['institution_phone'] = $instPhone;
        $store['tenant']['institution_email'] = $instEmail;
        $store['tenant']['branches'] = $branches;
        $store['tenant']['geofence_enabled'] = !empty($geo['enabled']) ? 1 : 0;
        $store['tenant']['geofence_lat'] = (float)$geo['latitude'];
        $store['tenant']['geofence_lng'] = (float)$geo['longitude'];
        $store['tenant']['geofence_radius_m'] = (int)$geo['radiusMeters'];
        $store['tenant']['geofence_label'] = (string)($geo['label'] ?? 'Main Campus');
        $store['tenant']['pf_enabled'] = !empty($rules['pfEnabled']);
        $store['tenant']['pf_percent'] = (float)$rules['pfEmployeePercent'];
        $store['tenant']['esic_enabled'] = !empty($rules['esicEnabled']);
        $store['tenant']['esic_percent'] = (float)$rules['esicPercent'];
        $store['tenant']['esic_ceiling'] = (int)$rules['esicWageCeiling'];
        $store['tenant']['pt_enabled'] = !empty($rules['professionalTaxEnabled']);
        $store['tenant']['pt_amount'] = (int)$rules['professionalTaxAmount'];
        $store['tenant']['tds_enabled'] = !empty($rules['tdsEnabled']);
        $store['tenant']['tds_percent'] = (float)$rules['tdsPercent'];
        $store['tenant']['late_grace_minutes'] = (int)($rules['lateGraceMinutes'] ?? 10);
        $store['tenant']['late_fine_per_min'] = (float)$rules['lateFinePerMinute'];
        $store['tenant']['overtime_multiplier'] = (float)$rules['overtimeRateMultiplier'];
        $store['tenant']['working_days_month'] = (int)$rules['workingDaysPerMonth'];
        $store['tenant']['whatsapp_enabled'] = $wa;
        save_json_store($store);
    }

    write_audit_log($user['username'], $user['role'], 'INSTITUTION_RULES_UPDATED', 'Settings', 'Updated institution profile, statutory payroll percentages, or GPS geofence rules.', 'Info');
    json_response(['tenant' => get_tenant_array($pdo)]);
}

// =========================================================================
// STAFF PORTAL ACCOUNTS: POST /api/staff-accounts & PUT /api/staff-accounts/:id
// =========================================================================
if ($route === 'staff-accounts' && $method === 'POST') {
    require_authority($user);
    if ($user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
        json_response(['error' => 'Only Nazim or Supreme Admin can create staff portal accounts.'], 403);
    }
    $uname = trim((string)($input['username'] ?? ''));
    $pass  = (string)($input['password'] ?? '');
    $dname = trim((string)($input['displayName'] ?? $uname));
    $role  = ($input['role'] ?? '') === 'manager' ? 'manager' : 'admin';
    $branch = trim((string)($input['branch'] ?? 'Main Campus')) ?: 'Main Campus';
    if ($uname === '' || strlen($pass) < 6) {
        json_response(['error' => 'Username and password (min 6 chars) required.'], 400);
    }
    $newId = 'usr-' . bin2hex(random_bytes(3));
    $hash  = password_hash($pass, PASSWORD_BCRYPT);

    if ($pdo) {
        $chk = $pdo->prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1');
        $chk->execute([$uname]);
        if ($chk->fetch()) json_response(['error' => 'Username already exists.'], 409);
        $pdo->prepare('INSERT INTO users (id, tenant_id, username, display_name, role, password_hash, branch, active) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, 1)')
            ->execute([$newId, $uname, $dname, $role, $hash, $branch]);
    } else {
        $store = load_json_store();
        foreach ($store['users'] as $u) {
            if (strcasecmp($u['username'], $uname) === 0) json_response(['error' => 'Username already exists.'], 409);
        }
        $store['users'][] = ['id' => $newId, 'username' => $uname, 'display_name' => $dname, 'role' => $role, 'password_hash' => $hash, 'branch' => $branch, 'active' => 1];
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'STAFF_ACCOUNT_CREATED', 'Settings', "Created {$role} account \"{$uname}\"", 'Warning');
    json_response(['id' => $newId, 'username' => $uname, 'displayName' => $dname, 'role' => $role, 'branch' => $branch, 'active' => true]);
}

if (preg_match('#^staff-accounts/([^/]+)$#', $route, $m) && $method === 'PUT') {
    require_authority($user);
    if ($user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
        json_response(['error' => 'Forbidden.'], 403);
    }
    $targetId = $m[1];
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
        $st->execute([$targetId]);
        $target = $st->fetch();
        if (!$target || $target['role'] === 'vendor') json_response(['error' => 'Account not found.'], 404);
        if (isset($input['active'])) {
            $pdo->prepare('UPDATE users SET active = ? WHERE id = ?')->execute([!empty($input['active']) ? 1 : 0, $targetId]);
        }
        if (!empty($input['newPassword']) && strlen(trim((string)$input['newPassword'])) >= 6) {
            $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([password_hash(trim((string)$input['newPassword']), PASSWORD_BCRYPT), $targetId]);
        }
        $uname = $target['username'];
    } else {
        $store = load_json_store();
        $uname = '';
        foreach ($store['users'] as &$u) {
            if ($u['id'] === $targetId && $u['role'] !== 'vendor') {
                if (isset($input['active'])) $u['active'] = !empty($input['active']) ? 1 : 0;
                if (!empty($input['newPassword']) && strlen(trim((string)$input['newPassword'])) >= 6) {
                    $u['password_hash'] = password_hash(trim((string)$input['newPassword']), PASSWORD_BCRYPT);
                }
                $uname = $u['username'];
                break;
            }
        }
        if ($uname === '') json_response(['error' => 'Account not found.'], 404);
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'STAFF_ACCOUNT_UPDATED', 'Settings', "Updated account \"{$uname}\"", 'Info');
    json_response(['ok' => true]);
}

// =========================================================================
// EMPLOYEES CRUD & TALEEMPRO CSV IMPORT
// =========================================================================
if ($route === 'employees' && $method === 'POST') {
    require_authority($user);
    $empCode = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $name    = trim((string)($input['name'] ?? ''));
    if ($empCode === '' || $name === '') {
        json_response(['error' => 'Employee ID and Name are required.'], 400);
    }
    $id          = 'emp-' . bin2hex(random_bytes(3));
    $guardian    = trim((string)($input['guardianName'] ?? ''));
    $gender      = in_array($input['gender'] ?? '', ['Male', 'Female', 'Other'], true) ? $input['gender'] : 'Male';
    $phone       = trim((string)($input['phone'] ?? ''));
    $email       = trim((string)($input['email'] ?? ''));
    $dept        = trim((string)($input['department'] ?? 'General')) ?: 'General';
    $desig       = trim((string)($input['designation'] ?? 'Staff')) ?: 'Staff';
    $branch      = trim((string)($input['branch'] ?? 'Main Campus')) ?: 'Main Campus';
    $shiftId     = trim((string)($input['shiftId'] ?? 'shift-morning')) ?: 'shift-morning';
    $salary      = (float)($input['monthlySalary'] ?? 20000);
    $bioId       = trim((string)($input['biometricId'] ?? ''));
    $bank        = trim((string)($input['bankName'] ?? ''));
    $accNo       = trim((string)($input['accountNo'] ?? ''));
    $ifsc        = strtoupper(trim((string)($input['ifsc'] ?? '')));
    $pan         = strtoupper(trim((string)($input['pan'] ?? '')));
    $uan         = trim((string)($input['uan'] ?? ''));
    $ay          = trim((string)($input['academicYear'] ?? '2026-2027')) ?: '2026-2027';
    $status      = ($input['status'] ?? 'Active') === 'Inactive' ? 'Inactive' : 'Active';
    $joined      = trim((string)($input['joinedDate'] ?? gmdate('Y-m-d'))) ?: gmdate('Y-m-d');
    $pin         = trim((string)($input['portalPin'] ?? ($phone !== '' ? substr($phone, -4) : '1234')));
    $pinHash     = password_hash($pin, PASSWORD_BCRYPT);

    if ($pdo) {
        $chk = $pdo->prepare('SELECT id FROM employees WHERE UPPER(employee_id) = ? LIMIT 1');
        $chk->execute([$empCode]);
        if ($chk->fetch()) json_response(['error' => 'Employee ID already exists.'], 409);

        $pdo->prepare('INSERT INTO employees (id, tenant_id, employee_id, name, guardian_name, gender, phone, email, department, designation, branch, shift_id, monthly_salary, biometric_id, bank_name, account_no, ifsc, pan, uan, academic_year, portal_pin_hash, status, joined_date) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$id, $empCode, $name, $guardian, $gender, $phone, $email, $dept, $desig, $branch, $shiftId, $salary, $bioId, $bank, $accNo, $ifsc, $pan, $uan, $ay, $pinHash, $status, $joined]);
    } else {
        $store = load_json_store();
        foreach ($store['employees'] as $e) {
            if (strtoupper($e['employee_id'] ?? $e['employeeId'] ?? '') === $empCode) json_response(['error' => 'Employee ID already exists.'], 409);
        }
        $store['employees'][] = [
            'id' => $id, 'employee_id' => $empCode, 'name' => $name, 'guardian_name' => $guardian, 'gender' => $gender,
            'phone' => $phone, 'email' => $email, 'department' => $dept, 'designation' => $desig, 'branch' => $branch,
            'shift_id' => $shiftId, 'monthly_salary' => $salary, 'biometric_id' => $bioId, 'bank_name' => $bank,
            'account_no' => $accNo, 'ifsc' => $ifsc, 'pan' => $pan, 'uan' => $uan, 'academic_year' => $ay,
            'portal_pin_hash' => $pinHash, 'status' => $status, 'joined_date' => $joined,
        ];
        save_json_store($store);
    }

    write_audit_log($user['username'], $user['role'], 'EMPLOYEE_CREATED', 'Employees', "Added employee {$empCode} ({$name})", 'Info');
    json_response([
        'id' => $id, 'employeeId' => $empCode, 'name' => $name, 'guardianName' => $guardian, 'gender' => $gender,
        'phone' => $phone, 'email' => $email, 'department' => $dept, 'designation' => $desig, 'branch' => $branch,
        'shiftId' => $shiftId, 'monthlySalary' => $salary, 'biometricId' => $bioId, 'bankName' => $bank,
        'accountNo' => $accNo, 'ifsc' => $ifsc, 'pan' => $pan, 'uan' => $uan, 'academicYear' => $ay,
        'status' => $status, 'joinedDate' => $joined,
    ]);
}

if (preg_match('#^employees/([^/]+)$#', $route, $m) && $method === 'PUT') {
    require_authority($user);
    $empUid = $m[1];
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM employees WHERE id = ? LIMIT 1');
        $st->execute([$empUid]);
        $cur = $st->fetch();
        if (!$cur) json_response(['error' => 'Employee not found.'], 404);
        $pdo->prepare('UPDATE employees SET name = ?, guardian_name = ?, phone = ?, email = ?, department = ?, designation = ?, branch = ?, shift_id = ?, monthly_salary = ?, biometric_id = ?, bank_name = ?, account_no = ?, ifsc = ?, pan = ?, uan = ?, status = ? WHERE id = ?')
            ->execute([
                $input['name'] ?? $cur['name'], $input['guardianName'] ?? $cur['guardian_name'],
                $input['phone'] ?? $cur['phone'], $input['email'] ?? $cur['email'],
                $input['department'] ?? $cur['department'], $input['designation'] ?? $cur['designation'],
                $input['branch'] ?? $cur['branch'], $input['shiftId'] ?? $cur['shift_id'],
                (float)($input['monthlySalary'] ?? $cur['monthly_salary']), $input['biometricId'] ?? $cur['biometric_id'],
                $input['bankName'] ?? $cur['bank_name'], $input['accountNo'] ?? $cur['account_no'],
                strtoupper((string)($input['ifsc'] ?? $cur['ifsc'])), strtoupper((string)($input['pan'] ?? $cur['pan'])),
                $input['uan'] ?? $cur['uan'], $input['status'] ?? $cur['status'], $empUid,
            ]);
        $st->execute([$empUid]);
        $updatedRow = $st->fetch();
        write_audit_log($user['username'], $user['role'], 'EMPLOYEE_UPDATED', 'Employees', "Updated employee {$cur['employee_id']}", 'Info');
        json_response(map_employee_row($updatedRow));
    }
    json_response(['error' => 'Employee not found.'], 404);
}

if (preg_match('#^employees/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    require_authority($user);
    $empUid = $m[1];
    if ($pdo) {
        $st = $pdo->prepare('SELECT employee_id, name FROM employees WHERE id = ? LIMIT 1');
        $st->execute([$empUid]);
        $emp = $st->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);
        $pdo->prepare('DELETE FROM employees WHERE id = ?')->execute([$empUid]);
        write_audit_log($user['username'], $user['role'], 'EMPLOYEE_DELETED', 'Employees', "Removed employee {$emp['employee_id']} ({$emp['name']})", 'Warning');
        json_response(['ok' => true]);
    }
    $store = load_json_store();
    $store['employees'] = array_values(array_filter($store['employees'], static fn($e) => $e['id'] !== $empUid));
    save_json_store($store);
    json_response(['ok' => true]);
}

if ($route === 'employees/import-csv' && $method === 'POST') {
    require_authority($user);
    $tenant = get_tenant_array($pdo);
    if (plan_rank($tenant['saasPlan']) < 2) {
        json_response(['error' => 'TaleemPro CSV Import requires Standard Plan or higher.'], 403);
    }
    $csvText = (string)($input['csvText'] ?? '');
    $lines   = array_values(array_filter(array_map('trim', preg_split('/\r?\n/', $csvText))));
    if (count($lines) < 2) {
        json_response(['error' => 'CSV must include header row and at least one data row.'], 400);
    }

    $imported = 0;
    $updated  = 0;
    if ($pdo) {
        $shifts = $pdo->query('SELECT id, name, code FROM shifts')->fetchAll();
        $chkStmt = $pdo->prepare('SELECT id FROM employees WHERE UPPER(employee_id) = ? LIMIT 1');
        $insStmt = $pdo->prepare('INSERT INTO employees (id, tenant_id, employee_id, name, guardian_name, gender, phone, email, department, designation, branch, shift_id, monthly_salary, biometric_id, bank_name, account_no, ifsc, pan, uan, academic_year, portal_pin_hash, status, joined_date) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Active", CURDATE())');
        $updStmt = $pdo->prepare('UPDATE employees SET name = ?, guardian_name = ?, gender = ?, phone = ?, email = ?, department = ?, designation = ?, shift_id = ?, monthly_salary = ?, biometric_id = ?, bank_name = ?, account_no = ?, ifsc = ?, pan = ?, uan = ?, academic_year = ? WHERE employee_id = ?');

        for ($i = 1; $i < count($lines); $i++) {
            $cols = array_map(static fn($c) => unsanitize_csv_val((string)$c), str_getcsv($lines[$i]));
            if (count($cols) < 7 || empty($cols[0]) || empty($cols[1])) continue;
            $empCode = strtoupper(trim($cols[0]));
            $shiftTok = strtolower(trim($cols[8] ?? ''));
            $shiftId = $shifts[0]['id'] ?? 'shift-morning';
            foreach ($shifts as $sh) {
                if (strtolower($sh['code']) === $shiftTok || ($shiftTok !== '' && str_contains(strtolower($sh['name']), $shiftTok))) {
                    $shiftId = $sh['id'];
                    break;
                }
            }
            $gender = ($cols[3] ?? '') === 'Female' ? 'Female' : (($cols[3] ?? '') === 'Other' ? 'Other' : 'Male');
            $phone  = trim($cols[4] ?? '');
            $chkStmt->execute([$empCode]);
            if ($chkStmt->fetch()) {
                $updStmt->execute([
                    trim($cols[1]), trim($cols[2] ?? ''), $gender, $phone, trim($cols[5] ?? ''),
                    trim($cols[6] ?? 'General'), trim($cols[7] ?? 'Faculty'), $shiftId,
                    (float)($cols[9] ?? 25000), trim($cols[10] ?? ''), trim($cols[11] ?? ''),
                    trim($cols[12] ?? ''), strtoupper(trim($cols[13] ?? '')), strtoupper(trim($cols[14] ?? '')),
                    trim($cols[15] ?? ''), trim($cols[16] ?? '2026-2027'), $empCode,
                ]);
                $updated++;
            } else {
                $pinHash = password_hash(substr($phone !== '' ? $phone : '1234', -4), PASSWORD_BCRYPT);
                $insStmt->execute([
                    'emp-' . bin2hex(random_bytes(3)), $empCode, trim($cols[1]), trim($cols[2] ?? ''), $gender, $phone,
                    trim($cols[5] ?? ''), trim($cols[6] ?? 'General'), trim($cols[7] ?? 'Faculty'),
                    $tenant['branches'][0] ?? 'Main Campus', $shiftId, (float)($cols[9] ?? 25000),
                    trim($cols[10] ?? ''), trim($cols[11] ?? ''), trim($cols[12] ?? ''),
                    strtoupper(trim($cols[13] ?? '')), strtoupper(trim($cols[14] ?? '')),
                    trim($cols[15] ?? ''), trim($cols[16] ?? '2026-2027'), $pinHash,
                ]);
                $imported++;
            }
        }
        $allEmps = array_map('map_employee_row', $pdo->query('SELECT * FROM employees ORDER BY employee_id ASC')->fetchAll());
    } else {
        json_response(['error' => 'Database unavailable'], 503);
    }

    write_audit_log($user['username'], $user['role'], 'TALEEMPRO_CSV_IMPORT', 'Employees', "Imported {$imported} new and updated {$updated} existing staff records via TaleemPro CSV", 'Info');
    json_response(['imported' => $imported, 'updated' => $updated, 'employees' => $allEmps]);
}

// =========================================================================
// SHIFTS CRUD
// =========================================================================
if ($route === 'shifts' && $method === 'POST') {
    require_authority($user);
    $name  = trim((string)($input['name'] ?? ''));
    $start = trim((string)($input['startTime'] ?? ''));
    $end   = trim((string)($input['endTime'] ?? ''));
    if ($name === '' || $start === '' || $end === '') {
        json_response(['error' => 'Shift name, start time, and end time are required.'], 400);
    }
    $id     = 'shift-' . bin2hex(random_bytes(3));
    $code   = trim((string)($input['code'] ?? (strtoupper(substr($name, 0, 3)) . '-01')));
    $grace  = (int)($input['graceMinutes'] ?? 10);
    $break  = (int)($input['breakMinutes'] ?? 30);
    $half   = (float)($input['halfDayHours'] ?? 4);
    $full   = (float)($input['fullDayHours'] ?? 8);
    $branch = trim((string)($input['branch'] ?? 'Main Campus')) ?: 'Main Campus';

    if ($pdo) {
        $pdo->prepare('INSERT INTO shifts (id, tenant_id, name, code, start_time, end_time, grace_minutes, break_minutes, half_day_hours, full_day_hours, branch) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$id, $name, $code, $start, $end, $grace, $break, $half, $full, $branch]);
    } else {
        $store = load_json_store();
        $store['shifts'][] = ['id' => $id, 'name' => $name, 'code' => $code, 'start_time' => $start, 'end_time' => $end, 'grace_minutes' => $grace, 'break_minutes' => $break, 'half_day_hours' => $half, 'full_day_hours' => $full, 'branch' => $branch];
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'SHIFT_CREATED', 'Shifts', "Created shift {$name} ({$start}-{$end})", 'Info');
    json_response(['id' => $id, 'name' => $name, 'code' => $code, 'startTime' => $start, 'endTime' => $end, 'graceMinutes' => $grace, 'breakMinutes' => $break, 'halfDayHours' => $half, 'fullDayHours' => $full, 'branch' => $branch]);
}

if (preg_match('#^shifts/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    require_authority($user);
    if ($pdo) {
        $pdo->prepare('DELETE FROM shifts WHERE id = ?')->execute([$m[1]]);
    } else {
        $store = load_json_store();
        $store['shifts'] = array_values(array_filter($store['shifts'], static fn($s) => $s['id'] !== $m[1]));
        save_json_store($store);
    }
    json_response(['ok' => true]);
}

// =========================================================================
// ATTENDANCE (Manual, Audit Correction, GPS Geofenced Self Check-In)
// =========================================================================
if ($route === 'attendance/manual' && $method === 'POST') {
    require_authority($user);
    $empId  = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $date   = trim((string)($input['date'] ?? gmdate('Y-m-d')));
    $signIn = $input['signIn'] ?? null;
    $signOut = $input['signOut'] ?? null;
    $statusIn = $input['status'] ?? null;

    if ($pdo) {
        $empStmt = $pdo->prepare('SELECT * FROM employees WHERE UPPER(employee_id) = ? LIMIT 1');
        $empStmt->execute([$empId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);

        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
        $shStmt->execute([$emp['shift_id']]);
        $shift = $shStmt->fetch() ?: null;
        $breakMins = (int)($shift['break_minutes'] ?? 0);

        $isOff = ($statusIn === 'Absent' || $statusIn === 'On Leave');
        $metrics = compute_attendance_metrics($isOff ? null : $signIn, $isOff ? null : $signOut, $shift, $breakMins);
        $finalStatus = $statusIn ?: $metrics['status'];
        $finalIn  = $isOff ? null : $signIn;
        $finalOut = $isOff ? null : $signOut;
        $workM = $isOff ? 0 : $metrics['workingMinutes'];
        $lateM = $isOff ? 0 : $metrics['lateMinutes'];
        $otM   = $isOff ? 0 : $metrics['overtimeMinutes'];

        $exStmt = $pdo->prepare('SELECT id FROM attendance_logs WHERE employee_id = ? AND attendance_date = ? LIMIT 1');
        $exStmt->execute([$emp['employee_id'], $date]);
        $exId = $exStmt->fetchColumn();

        if ($exId) {
            $pdo->prepare('UPDATE attendance_logs SET shift_id = ?, sign_in = ?, sign_out = ?, break_minutes = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ?, source = "Manual" WHERE id = ?')
                ->execute([$emp['shift_id'], $finalIn, $finalOut, $breakMins, $workM, $lateM, $otM, $finalStatus, $exId]);
            $attId = $exId;
        } else {
            $attId = 'att-' . bin2hex(random_bytes(3));
            $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Manual")')
                ->execute([$attId, $emp['employee_id'], $date, $emp['shift_id'], $finalIn, $finalOut, $breakMins, $workM, $lateM, $otM, $finalStatus]);
        }

        write_audit_log($user['username'], $user['role'], 'MANUAL_ATTENDANCE_LOGGED', 'Attendance', "Marked {$emp['employee_id']} as {$finalStatus} on {$date}", 'Info');
        json_response([
            'id' => $attId, 'employeeId' => $emp['employee_id'], 'employeeName' => $emp['name'],
            'biometricId' => $emp['biometric_id'] ?? '', 'branch' => $emp['branch'] ?? 'Main Campus',
            'date' => $date, 'shiftId' => $emp['shift_id'] ?? '', 'signIn' => $finalIn, 'signOut' => $finalOut,
            'breakMinutes' => $breakMins, 'workingMinutes' => $workM, 'lateMinutes' => $lateM,
            'overtimeMinutes' => $otM, 'status' => $finalStatus, 'source' => 'Manual',
        ]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if ($route === 'attendance/correction' && $method === 'POST') {
    require_authority($user);
    $tenant = get_tenant_array($pdo);
    if (plan_rank($tenant['saasPlan']) < 2) {
        json_response(['error' => 'Attendance corrections require Standard Plan or higher.'], 403);
    }
    $attId  = (string)($input['attendanceId'] ?? '');
    $newIn  = $input['newSignIn'] ?? null;
    $newOut = $input['newSignOut'] ?? null;
    $reason = trim((string)($input['reason'] ?? ''));
    if ($attId === '' || strlen($reason) < 3) {
        json_response(['error' => 'Correction reason is required for audit compliance.'], 400);
    }
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM attendance_logs WHERE id = ? LIMIT 1');
        $st->execute([$attId]);
        $att = $st->fetch();
        if (!$att) json_response(['error' => 'Attendance record not found.'], 404);

        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
        $shStmt->execute([$att['shift_id']]);
        $shift = $shStmt->fetch() ?: null;
        $metrics = compute_attendance_metrics($newIn, $newOut, $shift, (int)$att['break_minutes']);

        $corId = 'cor-' . bin2hex(random_bytes(3));
        $pdo->prepare('INSERT INTO attendance_corrections (id, attendance_id, employee_id, old_sign_in, old_sign_out, new_sign_in, new_sign_out, reason, corrected_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$corId, $att['id'], $att['employee_id'], $att['sign_in'], $att['sign_out'], $newIn, $newOut, $reason, $user['username']]);

        $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ? WHERE id = ?')
            ->execute([$newIn, $newOut, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $attId]);

        write_audit_log($user['username'], $user['role'], 'ATTENDANCE_CORRECTED', 'Attendance', "Corrected {$att['employee_id']} ({$att['attendance_date']}) | Reason: {$reason}", 'Warning');
        json_response(['ok' => true]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if ($route === 'attendance/gps-checkin' && $method === 'POST') {
    $tenant = get_tenant_array($pdo);
    if (plan_rank($tenant['saasPlan']) < 4) {
        json_response(['error' => 'GPS Geofenced Self Check-In requires Premium Plan.'], 403);
    }
    $empId = (string)($user['employeeId'] ?? '');
    if ($empId === '') json_response(['error' => 'Employee profile required.'], 403);

    $action = (string)($input['action'] ?? 'checkin');
    $lat = isset($input['latitude']) ? (float)$input['latitude'] : null;
    $lng = isset($input['longitude']) ? (float)$input['longitude'] : null;
    $geo = $tenant['geofence'];
    $distanceMeters = 0;

    if (!empty($geo['enabled']) && ($action === 'checkin' || $action === 'checkout')) {
        if ($lat === null || $lng === null) {
            json_response(['error' => 'GPS coordinates are required for campus geofence verification.'], 400);
        }
        $distanceMeters = haversine_meters($lat, $lng, (float)$geo['latitude'], (float)$geo['longitude']);
        if ($distanceMeters > (int)$geo['radiusMeters']) {
            json_response([
                'error' => "Outside campus geofence ({$distanceMeters}m away; allowed radius is {$geo['radiusMeters']}m).",
                'distanceMeters' => $distanceMeters,
                'allowedMeters' => (int)$geo['radiusMeters'],
            ], 403);
        }
    }

    if ($pdo) {
        $empStmt = $pdo->prepare('SELECT * FROM employees WHERE employee_id = ? LIMIT 1');
        $empStmt->execute([$empId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee record not found.'], 404);

        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
        $shStmt->execute([$emp['shift_id']]);
        $shift = $shStmt->fetch() ?: null;

        $todayStr = gmdate('Y-m-d');
        $nowHHMM  = gmdate('H:i');

        $attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE employee_id = ? AND attendance_date = ? LIMIT 1');
        $attStmt->execute([$empId, $todayStr]);
        $att = $attStmt->fetch();

        if ($action === 'checkin') {
            if ($att && !empty($att['sign_in'])) json_response(['error' => 'You have already checked in today.'], 400);
            $metrics = compute_attendance_metrics($nowHHMM, null, $shift, 0);
            $attId = 'att-' . bin2hex(random_bytes(3));
            $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source, gps_lat, gps_lng) VALUES (?, "tenant-1", ?, ?, ?, ?, 0, 0, ?, 0, ?, "GPS Mobile", ?, ?)')
                ->execute([$attId, $empId, $todayStr, $emp['shift_id'], $nowHHMM, $metrics['lateMinutes'], $metrics['status'], $lat ?? $geo['latitude'], $lng ?? $geo['longitude']]);
        } elseif ($action === 'break_start') {
            if (!$att || empty($att['sign_in'])) json_response(['error' => 'Check in first before starting break.'], 400);
            $pdo->prepare('UPDATE attendance_logs SET break_active_since = UTC_TIMESTAMP() WHERE id = ?')->execute([$att['id']]);
        } elseif ($action === 'break_end') {
            if (!$att || empty($att['break_active_since'])) json_response(['error' => 'No active break found.'], 400);
            $diffMins = max(1, (int)round((time() - strtotime((string)$att['break_active_since'])) / 60));
            $pdo->prepare('UPDATE attendance_logs SET break_minutes = break_minutes + ?, break_active_since = NULL WHERE id = ?')->execute([$diffMins, $att['id']]);
        } elseif ($action === 'checkout') {
            if (!$att || empty($att['sign_in'])) json_response(['error' => 'Check in first before checking out.'], 400);
            $brk = (int)$att['break_minutes'];
            if (!empty($att['break_active_since'])) {
                $brk += max(1, (int)round((time() - strtotime((string)$att['break_active_since'])) / 60));
            }
            $metrics = compute_attendance_metrics($att['sign_in'], $nowHHMM, $shift, $brk);
            $pdo->prepare('UPDATE attendance_logs SET sign_out = ?, break_minutes = ?, break_active_since = NULL, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ? WHERE id = ?')
                ->execute([$nowHHMM, $brk, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $att['id']]);
        }

        write_audit_log($empId, 'employee', 'GPS_' . strtoupper($action), 'SelfService', "GPS {$action} for {$emp['name']} at {$nowHHMM} ({$distanceMeters}m)", 'Info');
        json_response(['ok' => true, 'distanceMeters' => $distanceMeters]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

// =========================================================================
// BIOMETRIC DEVICES, MAPPING & USB LOG IMPORTER
// =========================================================================
if ($route === 'biometric/devices' && $method === 'POST') {
    require_authority($user);
    $tenant = get_tenant_array($pdo);
    if (plan_rank($tenant['saasPlan']) < 3) {
        json_response(['error' => 'Biometric Integration requires Advance Plan or higher.'], 403);
    }
    $devName = trim((string)($input['deviceName'] ?? ''));
    $serial  = strtoupper(trim((string)($input['serialNumber'] ?? '')));
    if ($devName === '' || $serial === '') {
        json_response(['error' => 'Device name and serial number are required.'], 400);
    }
    $id       = 'dev-' . bin2hex(random_bytes(3));
    $brand    = trim((string)($input['brand'] ?? 'eSSL')) ?: 'eSSL';
    $model    = trim((string)($input['model'] ?? 'Cloud Terminal')) ?: 'Cloud Terminal';
    $branch   = trim((string)($input['branch'] ?? 'Main Campus')) ?: 'Main Campus';
    $location = trim((string)($input['location'] ?? 'Main Entrance')) ?: 'Main Entrance';
    $token    = 'te_bio_' . bin2hex(random_bytes(6));

    if ($pdo) {
        $pdo->prepare('INSERT INTO biometric_devices (id, tenant_id, device_name, serial_number, brand, model, branch, location, push_token, status, total_punches_synced) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, ?, ?, "Online", 0)')
            ->execute([$id, $devName, $serial, $brand, $model, $branch, $location, $token]);
        write_audit_log($user['username'], $user['role'], 'BIOMETRIC_DEVICE_ADDED', 'Biometric', "Registered {$brand} {$model} ({$serial}) at {$branch}", 'Info');
        json_response([
            'id' => $id, 'deviceName' => $devName, 'serialNumber' => $serial, 'brand' => $brand,
            'model' => $model, 'branch' => $branch, 'location' => $location, 'pushToken' => $token,
            'lastSyncAt' => null, 'status' => 'Online', 'totalPunchesSynced' => 0,
        ]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if (preg_match('#^biometric/devices/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    require_authority($user);
    if ($pdo) {
        $pdo->prepare('DELETE FROM biometric_devices WHERE id = ?')->execute([$m[1]]);
        json_response(['ok' => true]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if ($route === 'biometric/map-employee' && $method === 'POST') {
    require_authority($user);
    $empId = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $bioId = trim((string)($input['biometricId'] ?? ''));
    if ($pdo) {
        $pdo->prepare('UPDATE employees SET biometric_id = ? WHERE UPPER(employee_id) = ?')->execute([$bioId, $empId]);
        write_audit_log($user['username'], $user['role'], 'BIOMETRIC_ID_MAPPED', 'Biometric', "Mapped {$empId} -> Biometric ID {$bioId}", 'Info');
        json_response(['ok' => true]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if ($route === 'biometric/import' && $method === 'POST') {
    require_authority($user);
    $tenant = get_tenant_array($pdo);
    if (plan_rank($tenant['saasPlan']) < 3) {
        json_response(['error' => 'Biometric Integration requires Advance Plan or higher.'], 403);
    }
    $rawLogText   = (string)($input['rawLogText'] ?? '');
    $deviceSerial = trim((string)($input['deviceSerial'] ?? 'USB-IMPORT'));
    $punches = parse_universal_punch_lines($rawLogText);
    if (count($punches) === 0) {
        json_response(['error' => 'No valid punch timestamps found in uploaded log.'], 400);
    }

    $matchedRecords = 0;
    $unmatchedIds   = [];

    if ($pdo) {
        $emps = $pdo->query('SELECT * FROM employees')->fetchAll();
        $empByBio = [];
        foreach ($emps as $e) {
            if (!empty($e['biometric_id'])) {
                $empByBio[ltrim((string)$e['biometric_id'], '0') ?: (string)$e['biometric_id']] = $e;
            }
        }
        $shifts = [];
        foreach ($pdo->query('SELECT * FROM shifts')->fetchAll() as $sh) {
            $shifts[$sh['id']] = $sh;
        }

        $grouped = [];
        foreach ($punches as $p) {
            $k = $p['biometricId'] . '|' . $p['date'];
            $grouped[$k][] = $p['time'];
        }

        foreach ($grouped as $key => $times) {
            [$bioId, $dateStr] = explode('|', $key, 2);
            $emp = $empByBio[$bioId] ?? null;
            if (!$emp) {
                if (!in_array($bioId, $unmatchedIds, true)) $unmatchedIds[] = $bioId;
                continue;
            }
            sort($times);
            $times = array_values(array_unique($times));
            $signIn  = $times[0];
            $signOut = count($times) > 1 ? $times[count($times) - 1] : null;
            $shift   = $shifts[$emp['shift_id']] ?? null;
            $brk     = (int)($shift['break_minutes'] ?? 30);
            $metrics = compute_attendance_metrics($signIn, $signOut, $shift, $brk);

            $exStmt = $pdo->prepare('SELECT id FROM attendance_logs WHERE employee_id = ? AND attendance_date = ? LIMIT 1');
            $exStmt->execute([$emp['employee_id'], $dateStr]);
            $exId = $exStmt->fetchColumn();

            if ($exId) {
                $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ?, break_minutes = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ?, source = "Biometric USB", device_serial = ? WHERE id = ?')
                    ->execute([$signIn, $signOut, $brk, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $deviceSerial, $exId]);
            } else {
                $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source, device_serial) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Biometric USB", ?)')
                    ->execute(['att-' . bin2hex(random_bytes(3)), $emp['employee_id'], $dateStr, $emp['shift_id'], $signIn, $signOut, $brk, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $deviceSerial]);
            }
            $matchedRecords++;
        }

        $pdo->prepare('UPDATE biometric_devices SET last_sync_at = UTC_TIMESTAMP(), status = "Online", total_punches_synced = total_punches_synced + ? WHERE serial_number = ?')
            ->execute([count($punches), $deviceSerial]);
        write_audit_log($user['username'], $user['role'], 'BIOMETRIC_USB_IMPORT', 'Biometric', 'Imported ' . count($punches) . " raw punches -> {$matchedRecords} attendance records updated", 'Info');
        json_response([
            'totalPunchesParsed' => count($punches),
            'matchedRecords' => $matchedRecords,
            'unmatchedIds' => $unmatchedIds,
        ]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

// =========================================================================
// LEAVES & DAILY WORK REPORTS
// =========================================================================
if ($route === 'leaves' && $method === 'POST') {
    $tenant = get_tenant_array($pdo);
    if (plan_rank($tenant['saasPlan']) < 2) {
        json_response(['error' => 'Leave Management requires Standard Plan or higher.'], 403);
    }
    $targetEmpId = (($user['portal'] ?? '') === 'login') ? (string)$user['employeeId'] : strtoupper(trim((string)($input['employeeId'] ?? '')));
    $leaveType = in_array($input['leaveType'] ?? '', ['Casual', 'Sick', 'Earned', 'Unpaid'], true) ? $input['leaveType'] : 'Casual';
    $fromDate  = trim((string)($input['fromDate'] ?? gmdate('Y-m-d')));
    $toDate    = trim((string)($input['toDate'] ?? $fromDate));
    $reason    = trim((string)($input['reason'] ?? ''));
    $days      = max(1, (int)round((strtotime($toDate) - strtotime($fromDate)) / 86400) + 1);
    $lvId      = 'lv-' . bin2hex(random_bytes(3));

    if ($pdo) {
        $empStmt = $pdo->prepare('SELECT employee_id, name, department FROM employees WHERE UPPER(employee_id) = ? LIMIT 1');
        $empStmt->execute([$targetEmpId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);

        $pdo->prepare('INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type, from_date, to_date, days, reason, status) VALUES (?, "tenant-1", ?, ?, ?, ?, ?, ?, "Pending")')
            ->execute([$lvId, $emp['employee_id'], $leaveType, $fromDate, $toDate, $days, $reason]);

        write_audit_log($user['username'], $user['role'], 'LEAVE_APPLIED', 'Leaves', "{$emp['name']} applied for {$days} day(s) {$leaveType} leave", 'Info');
        json_response([
            'id' => $lvId, 'employeeId' => $emp['employee_id'], 'employeeName' => $emp['name'],
            'department' => $emp['department'], 'leaveType' => $leaveType, 'fromDate' => $fromDate,
            'toDate' => $toDate, 'days' => $days, 'reason' => $reason, 'status' => 'Pending',
            'appliedAt' => gmdate('c'),
        ]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if (preg_match('#^leaves/([^/]+)$#', $route, $m) && $method === 'PUT') {
    require_authority($user);
    $lvId   = $m[1];
    $status = ($input['status'] ?? '') === 'Rejected' ? 'Rejected' : 'Approved';
    if ($pdo) {
        $pdo->prepare('UPDATE leave_requests SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ?')
            ->execute([$status, $user['username'], $lvId]);
        write_audit_log($user['username'], $user['role'], 'LEAVE_' . strtoupper($status), 'Leaves', "{$status} leave request {$lvId}", 'Info');
        json_response(['ok' => true, 'id' => $lvId, 'status' => $status]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if ($route === 'work-reports' && $method === 'POST') {
    $tenant = get_tenant_array($pdo);
    if (plan_rank($tenant['saasPlan']) < 4) {
        json_response(['error' => 'Daily Work Reports require Premium Plan.'], 403);
    }
    $empId = (string)($user['employeeId'] ?? $input['employeeId'] ?? '');
    $date  = trim((string)($input['date'] ?? gmdate('Y-m-d')));
    $summary = trim((string)($input['summary'] ?? ''));
    $tasks   = trim((string)($input['tasksCompleted'] ?? ''));
    $hours   = (float)($input['hoursSpent'] ?? 7);
    $wrId    = 'wr-' . bin2hex(random_bytes(3));

    if ($pdo) {
        $empStmt = $pdo->prepare('SELECT employee_id, name, department FROM employees WHERE employee_id = ? LIMIT 1');
        $empStmt->execute([$empId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);

        $pdo->prepare('INSERT INTO work_reports (id, tenant_id, employee_id, report_date, summary, tasks_completed, hours_spent) VALUES (?, "tenant-1", ?, ?, ?, ?, ?)')
            ->execute([$wrId, $emp['employee_id'], $date, $summary, $tasks, $hours]);

        json_response([
            'id' => $wrId, 'employeeId' => $emp['employee_id'], 'employeeName' => $emp['name'],
            'department' => $emp['department'], 'date' => $date, 'summary' => $summary,
            'tasksCompleted' => $tasks, 'hoursSpent' => $hours, 'submittedAt' => gmdate('c'),
        ]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

// =========================================================================
// PAYROLL GENERATION, ITEM EDITING & WORKFLOW APPROVAL
// =========================================================================
if ($route === 'payroll/generate' && $method === 'POST') {
    require_authority($user);
    $month = trim((string)($input['month'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}$/', $month)) {
        json_response(['error' => 'Valid YYYY-MM month is required.'], 400);
    }
    $ay = trim((string)($input['academicYear'] ?? '2026-2027')) ?: '2026-2027';
    $tenant = get_tenant_array($pdo);
    $caps   = build_capabilities($tenant['saasPlan']);
    $rules  = $tenant['payrollRules'];
    $workingDays = max(1, (int)$rules['workingDaysPerMonth']);
    $runId = 'pay-' . $month;

    if ($pdo) {
        $exStmt = $pdo->prepare('SELECT status FROM payroll_runs WHERE id = ? LIMIT 1');
        $exStmt->execute([$runId]);
        if ($exStmt->fetchColumn() === 'Approved') {
            json_response(['error' => "Payroll for {$month} is already Approved and locked."], 400);
        }

        // Preserve manual bonus / advance edits if recalculating a Draft/Reviewed month
        $existingItems = [];
        $itStmt = $pdo->prepare('SELECT employee_id, bonus_allowance, advance_deduction FROM payroll_items WHERE payroll_run_id = ?');
        $itStmt->execute([$runId]);
        foreach ($itStmt->fetchAll() as $ir) {
            $existingItems[$ir['employee_id']] = $ir;
        }

        $pdo->prepare('INSERT INTO payroll_runs (id, tenant_id, month, academic_year, status, generated_by) VALUES (?, "tenant-1", ?, ?, "Draft", ?) ON DUPLICATE KEY UPDATE academic_year = VALUES(academic_year), status = "Draft", generated_by = VALUES(generated_by), generated_at = UTC_TIMESTAMP()')
            ->execute([$runId, $month, $ay, $user['username']]);
        $pdo->prepare('DELETE FROM payroll_items WHERE payroll_run_id = ?')->execute([$runId]);

        $emps = $pdo->query('SELECT * FROM employees WHERE status = "Active" ORDER BY employee_id ASC')->fetchAll();
        $attStmt = $pdo->prepare('SELECT status, late_minutes, overtime_minutes FROM attendance_logs WHERE employee_id = ? AND attendance_date LIKE ?');
        $lvStmt  = $pdo->prepare('SELECT COALESCE(SUM(days), 0) FROM leave_requests WHERE employee_id = ? AND status = "Approved" AND (from_date LIKE ? OR to_date LIKE ?)');
        $insItem = $pdo->prepare('INSERT INTO payroll_items (id, payroll_run_id, employee_id, present_days, absent_days, leave_days, late_minutes, overtime_minutes, earned_basic, overtime_pay, bonus_allowance, late_fine, advance_deduction, pf_deduction, esic_deduction, professional_tax, tds_deduction, gross_earnings, total_deductions, net_payable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

        $totalGross = 0.0;
        $totalDed   = 0.0;
        $totalNet   = 0.0;

        foreach ($emps as $emp) {
            $attStmt->execute([$emp['employee_id'], $month . '%']);
            $logs = $attStmt->fetchAll();

            $lvStmt->execute([$emp['employee_id'], $month . '%', $month . '%']);
            $leaveDays = (float)$lvStmt->fetchColumn();

            $recPresent = 0.0;
            $lateMin = 0;
            $otMin   = 0;
            foreach ($logs as $l) {
                if ($l['status'] === 'Present' || $l['status'] === 'Late') $recPresent += 1.0;
                elseif ($l['status'] === 'Half Day') $recPresent += 0.5;
                $lateMin += (int)$l['late_minutes'];
                $otMin   += (int)$l['overtime_minutes'];
            }
            $presentDays = count($logs) > 0
                ? min($workingDays, max($recPresent, $workingDays - 2))
                : max(0.0, $workingDays - $leaveDays);
            $absentDays = max(0.0, $workingDays - $presentDays - $leaveDays);

            $base = (float)$emp['monthly_salary'];
            $dailyRate = $base / $workingDays;
            $hourlyRate = $dailyRate / 8.0;
            $earnedBasic = round($dailyRate * ($presentDays + $leaveDays));

            $overtimePay = $caps['lateFineAndOvertime'] ? round(($otMin / 60.0) * $hourlyRate * (float)$rules['overtimeRateMultiplier']) : 0.0;
            $bonus       = (float)($existingItems[$emp['employee_id']]['bonus_allowance'] ?? 0);
            $lateFine    = $caps['lateFineAndOvertime'] ? round($lateMin * (float)$rules['lateFinePerMinute']) : 0.0;
            $advance     = (float)($existingItems[$emp['employee_id']]['advance_deduction'] ?? 0);

            $pf   = ($caps['indianStatutoryPayroll'] && !empty($rules['pfEnabled'])) ? round(min($earnedBasic, 15000.0) * ((float)$rules['pfEmployeePercent'] / 100.0)) : 0.0;
            $esic = ($caps['indianStatutoryPayroll'] && !empty($rules['esicEnabled']) && $base <= (int)$rules['esicWageCeiling']) ? round($earnedBasic * ((float)$rules['esicPercent'] / 100.0)) : 0.0;
            $pt   = ($caps['indianStatutoryPayroll'] && !empty($rules['professionalTaxEnabled']) && $earnedBasic >= 15000.0) ? (float)$rules['professionalTaxAmount'] : 0.0;
            $tds  = ($caps['indianStatutoryPayroll'] && !empty($rules['tdsEnabled']) && $base >= 50000.0) ? round($earnedBasic * ((float)$rules['tdsPercent'] / 100.0)) : 0.0;

            $gross = $earnedBasic + $overtimePay + $bonus;
            $ded   = $lateFine + $advance + $pf + $esic + $pt + $tds;
            $net   = max(0.0, $gross - $ded);

            $totalGross += $gross;
            $totalDed   += $ded;
            $totalNet   += $net;

            $insItem->execute([
                bin2hex(random_bytes(8)), $runId, $emp['employee_id'], $presentDays, $absentDays, $leaveDays,
                $lateMin, $otMin, $earnedBasic, $overtimePay, $bonus, $lateFine, $advance,
                $pf, $esic, $pt, $tds, $gross, $ded, $net,
            ]);
        }

        $pdo->prepare('UPDATE payroll_runs SET total_gross = ?, total_deductions = ?, total_net_payable = ? WHERE id = ?')
            ->execute([$totalGross, $totalDed, $totalNet, $runId]);

        write_audit_log($user['username'], $user['role'], 'PAYROLL_CALCULATED', 'Payroll', "Calculated payroll run for {$month} (Net INR {$totalNet})", 'Info');
        $runs = build_pdo_payroll_runs($pdo);
        foreach ($runs as $r) {
            if ($r['id'] === $runId) json_response($r);
        }
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if (preg_match('#^payroll/([^/]+)/item$#', $route, $m) && $method === 'PUT') {
    require_authority($user);
    $runId = $m[1];
    $empId = (string)($input['employeeId'] ?? '');
    $bonus = max(0.0, (float)($input['bonusAllowance'] ?? 0));
    $adv   = max(0.0, (float)($input['advanceLoanDeduction'] ?? 0));

    if ($pdo) {
        $rStmt = $pdo->prepare('SELECT status FROM payroll_runs WHERE id = ? LIMIT 1');
        $rStmt->execute([$runId]);
        $status = $rStmt->fetchColumn();
        if (!$status) json_response(['error' => 'Payroll run not found.'], 404);
        if ($status === 'Approved') json_response(['error' => 'Cannot edit an Approved payroll run.'], 400);

        $itStmt = $pdo->prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ? AND employee_id = ? LIMIT 1');
        $itStmt->execute([$runId, $empId]);
        $item = $itStmt->fetch();
        if (!$item) json_response(['error' => 'Employee line item not found.'], 404);

        $gross = (float)$item['earned_basic'] + (float)$item['overtime_pay'] + $bonus;
        $ded   = (float)$item['late_fine'] + $adv + (float)$item['pf_deduction'] + (float)$item['esic_deduction'] + (float)$item['professional_tax'] + (float)$item['tds_deduction'];
        $net   = max(0.0, $gross - $ded);

        $pdo->prepare('UPDATE payroll_items SET bonus_allowance = ?, advance_deduction = ?, gross_earnings = ?, total_deductions = ?, net_payable = ? WHERE id = ?')
            ->execute([$bonus, $adv, $gross, $ded, $net, $item['id']]);

        $sums = $pdo->prepare('SELECT COALESCE(SUM(gross_earnings),0) AS tg, COALESCE(SUM(total_deductions),0) AS td, COALESCE(SUM(net_payable),0) AS tn FROM payroll_items WHERE payroll_run_id = ?');
        $sums->execute([$runId]);
        $s = $sums->fetch();
        $pdo->prepare('UPDATE payroll_runs SET total_gross = ?, total_deductions = ?, total_net_payable = ? WHERE id = ?')
            ->execute([$s['tg'], $s['td'], $s['tn'], $runId]);

        foreach (build_pdo_payroll_runs($pdo) as $r) {
            if ($r['id'] === $runId) json_response($r);
        }
    }
    json_response(['error' => 'Database unavailable'], 503);
}

if (preg_match('#^payroll/([^/]+)/status$#', $route, $m) && $method === 'PUT') {
    require_authority($user);
    $runId  = $m[1];
    $status = (string)($input['status'] ?? 'Reviewed');
    if (!in_array($status, ['Draft', 'Reviewed', 'Approved'], true)) {
        json_response(['error' => 'Invalid payroll status.'], 400);
    }
    if ($pdo) {
        if ($status === 'Reviewed') {
            $pdo->prepare('UPDATE payroll_runs SET status = "Reviewed", reviewed_by = ? WHERE id = ?')->execute([$user['username'], $runId]);
        } elseif ($status === 'Approved') {
            $pdo->prepare('UPDATE payroll_runs SET status = "Approved", approved_by = ?, approved_at = UTC_TIMESTAMP() WHERE id = ?')->execute([$user['username'], $runId]);
        } else {
            $pdo->prepare('UPDATE payroll_runs SET status = "Draft" WHERE id = ?')->execute([$runId]);
        }
        write_audit_log($user['username'], $user['role'], 'PAYROLL_' . strtoupper($status), 'Payroll', "Payroll run {$runId} transitioned to {$status}", $status === 'Approved' ? 'Warning' : 'Info');
        foreach (build_pdo_payroll_runs($pdo) as $r) {
            if ($r['id'] === $runId) json_response($r);
        }
    }
    json_response(['error' => 'Database unavailable'], 503);
}

json_response(['error' => "Route /api/{$route} not found"], 404);
