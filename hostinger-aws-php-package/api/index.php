<?php
/**
 * Techno StaffPay ERP — Unified Multi-Tenant PHP REST API Router for Hostinger / AWS Apache
 * Routes /api/* calls cleanly to MySQL (PDO) with automatic JSON fallback.
 */
declare(strict_types=1);
ob_start();
require_once __DIR__ . '/../config/db.php';

set_exception_handler(static function (Throwable $e): void {
    json_response([
        'error' => 'Server error: ' . $e->getMessage(),
        'code' => 'SERVER_ERROR',
    ], 500);
});

$route  = trim((string)($_GET['route'] ?? ''), '/');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$methodOverride = strtoupper(trim((string)($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'] ?? '')));
if ($method === 'POST' && in_array($methodOverride, ['PUT', 'PATCH', 'DELETE'], true)) {
    $method = $methodOverride;
}
$input  = get_json_input();
$pdo    = get_pdo();

function normalize_subdomain_host(string $raw): string {
    $host = strtolower(trim($raw));
    $host = preg_replace('#^https?://#i', '', $host);
    $host = explode('/', $host)[0];
    $host = explode(':', $host)[0];
    $host = trim((string)$host, " \t\n\r\0\x0B.");
    if ($host !== '' && !str_contains($host, '.')) {
        $host .= '.technoevident.tech';
    }
    return $host;
}

function ist_tz(): DateTimeZone {
    static $tz = null;
    if ($tz === null) {
        $tz = new DateTimeZone('Asia/Kolkata');
    }
    return $tz;
}

function ist_today(): string {
    return (new DateTimeImmutable('now', ist_tz()))->format('Y-m-d');
}

function ist_hhmm(?int $unixTs = null): string {
    $dt = $unixTs !== null
        ? (new DateTimeImmutable('@' . $unixTs))->setTimezone(ist_tz())
        : new DateTimeImmutable('now', ist_tz());
    return $dt->format('H:i');
}

function parse_punch_ist_datetime(string $raw): array {
    $raw = trim($raw);
    if ($raw === '') {
        $dt = new DateTimeImmutable('now', ist_tz());
        return ['date' => $dt->format('Y-m-d'), 'time' => $dt->format('H:i')];
    }
    try {
        $dt = new DateTimeImmutable($raw, ist_tz());
        $dt = $dt->setTimezone(ist_tz());
        return ['date' => $dt->format('Y-m-d'), 'time' => $dt->format('H:i')];
    } catch (Throwable $e) {
        $ts = strtotime($raw);
        if ($ts === false) {
            $dt = new DateTimeImmutable('now', ist_tz());
            return ['date' => $dt->format('Y-m-d'), 'time' => $dt->format('H:i')];
        }
        $dt = (new DateTimeImmutable('@' . $ts))->setTimezone(ist_tz());
        return ['date' => $dt->format('Y-m-d'), 'time' => $dt->format('H:i')];
    }
}


function get_table_columns(PDO $pdo, string $table): array {
    static $cache = [];
    $allowed = [
        'tenants', 'users', 'shifts', 'employees', 'biometric_devices',
        'attendance_logs', 'attendance_corrections', 'leave_requests',
        'work_reports', 'payroll_runs', 'payroll_items',
    ];
    if (!in_array($table, $allowed, true)) {
        throw new InvalidArgumentException("Unsupported table lookup: {$table}");
    }
    if (isset($cache[$table])) return $cache[$table];

    $cols = [];
    $stmt = $pdo->query("SHOW COLUMNS FROM `{$table}`");
    if ($stmt) {
        foreach ($stmt->fetchAll() as $col) {
            if (!empty($col['Field'])) {
                $cols[(string)$col['Field']] = $col;
            }
        }
    }
    $cache[$table] = $cols;
    return $cols;
}

function get_column_enum_values(PDO $pdo, string $table, string $column): array {
    $cols = get_table_columns($pdo, $table);
    $type = (string)($cols[$column]['Type'] ?? '');
    if (!preg_match('/^enum\((.+)\)$/i', $type, $m)) return [];
    preg_match_all("/'((?:[^'\\\\]|\\\\.)*)'/", $m[1], $matches);
    return array_map(static fn($v) => str_replace(["\\'", "\\\\"], ["'", "\\"], $v), $matches[1] ?? []);
}

function db_license_column_value(string $status): string {
    return $status === 'On Hold' ? 'Suspended' : $status;
}

function db_license_column_value_for_pdo(?PDO $pdo, string $status): string {
    if ($pdo) {
        $enumVals = get_column_enum_values($pdo, 'tenants', 'license_status');
        if (!empty($enumVals)) {
            if (in_array($status, $enumVals, true)) return $status;
            if ($status === 'On Hold' && in_array('Suspended', $enumVals, true)) return 'Suspended';
            return $enumVals[0];
        }
    }
    return db_license_column_value($status);
}

function pdo_insert_filtered(PDO $pdo, string $table, array $data): void {
    $cols = get_table_columns($pdo, $table);
    $filtered = [];
    foreach ($data as $k => $v) {
        if (isset($cols[$k])) {
            $filtered[$k] = $v;
        }
    }
    if (empty($filtered)) {
        throw new RuntimeException("No matching columns available for insert into {$table}.");
    }
    $colSql = implode(', ', array_map(static fn($c) => "`{$c}`", array_keys($filtered)));
    $phSql  = implode(', ', array_fill(0, count($filtered), '?'));
    $pdo->prepare("INSERT INTO `{$table}` ({$colSql}) VALUES ({$phSql})")->execute(array_values($filtered));
}

function pdo_update_filtered(PDO $pdo, string $table, array $data, array $where): void {
    $cols = get_table_columns($pdo, $table);
    $filtered = [];
    foreach ($data as $k => $v) {
        if (isset($cols[$k]) && !array_key_exists($k, $where)) {
            $filtered[$k] = $v;
        }
    }
    if (empty($filtered)) return;

    $whereParts = [];
    $params = array_values($filtered);
    foreach ($where as $wk => $wv) {
        if (!isset($cols[$wk])) {
            throw new RuntimeException("Missing WHERE column {$wk} on {$table}.");
        }
        $whereParts[] = "`{$wk}` = ?";
        $params[] = $wv;
    }
    if (empty($whereParts)) {
        throw new RuntimeException("Refusing unfiltered UPDATE on {$table}.");
    }
    $setSql = implode(', ', array_map(static fn($c) => "`{$c}` = ?", array_keys($filtered)));
    $whereSql = implode(' AND ', $whereParts);
    $pdo->prepare("UPDATE `{$table}` SET {$setSql} WHERE {$whereSql}")->execute($params);
}

function select_tenants_ordered(PDO $pdo): array {
    $cols = get_table_columns($pdo, 'tenants');
    $sql = isset($cols['created_at']) ? 'SELECT * FROM tenants ORDER BY created_at ASC' : 'SELECT * FROM tenants';
    $stmt = $pdo->query($sql);
    return $stmt ? $stmt->fetchAll() : [];
}


function map_tenant_row(array $row): array {
    $meta = parse_tenant_branches_meta($row);
    $rawStatus = (string)($row['license_status'] ?? 'Active');
    $effectiveStatus = $rawStatus;
    if ($rawStatus === 'Suspended' && $meta['billingHold']) {
        $effectiveStatus = 'On Hold';
    }
    return [
        'id' => $row['id'] ?? 'tenant-1',
        'subdomain' => $row['subdomain'] ?? 'payroll.technoevident.tech',
        'brand' => $row['brand'] ?? 'TaleemPro',
        'institutionName' => $row['institution_name'] ?? 'Techno Evident',
        'institutionAddress' => $row['institution_address'] ?? '',
        'institutionPhone' => $row['institution_phone'] ?? '',
        'institutionEmail' => $row['institution_email'] ?? '',
        'saasPlan' => $row['saas_plan'] ?? 'Premium',
        'licenseExpiry' => $row['license_expiry'] ?? '2027-03-31',
        'licenseStatus' => $effectiveStatus,
        'branches' => $meta['branches'],
        'leavePolicy' => $meta['leavePolicy'],
        'featureOverrides' => $meta['featureOverrides'],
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

function get_tenant_array(?PDO $pdo, string $tenantId = 'tenant-1'): array {
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM tenants WHERE id = ? LIMIT 1');
        $st->execute([$tenantId]);
        $row = $st->fetch();
        if (!$row) {
            $cols = get_table_columns($pdo, 'tenants');
            $sql = isset($cols['created_at']) ? 'SELECT * FROM tenants ORDER BY created_at ASC LIMIT 1' : 'SELECT * FROM tenants LIMIT 1';
            $row = $pdo->query($sql)->fetch();
        }
        if ($row) return map_tenant_row($row);
    }
    $store = load_json_store();
    foreach ($store['tenants'] as $t) {
        if (($t['id'] ?? '') === $tenantId) return map_tenant_row($t);
    }
    return map_tenant_row($store['tenants'][0] ?? $store['tenant']);
}

function resolve_active_tenant_id(?PDO $pdo, array $user): string {
    $tid = trim((string)($user['tenantId'] ?? ''));
    if ($tid === '') $tid = 'tenant-1';
    if ($pdo) {
        $chk = $pdo->prepare('SELECT id FROM tenants WHERE id = ? LIMIT 1');
        $chk->execute([$tid]);
        if ($chk->fetchColumn()) return $tid;
        $cols = get_table_columns($pdo, 'tenants');
        $sql = isset($cols['created_at']) ? 'SELECT id FROM tenants ORDER BY created_at ASC LIMIT 1' : 'SELECT id FROM tenants LIMIT 1';
        $fallback = $pdo->query($sql)->fetchColumn();
        return $fallback ? (string)$fallback : 'tenant-1';
    }
    $store = load_json_store();
    foreach ($store['tenants'] as $t) {
        if (($t['id'] ?? '') === $tid) return $tid;
    }
    return (string)($store['tenants'][0]['id'] ?? 'tenant-1');
}

function get_tenant_raw_meta(?PDO $pdo, string $tenantId = 'tenant-1'): array {
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM tenants WHERE id = ? LIMIT 1');
        $st->execute([$tenantId]);
        $row = $st->fetch();
        if ($row) return parse_tenant_branches_meta($row);
    }
    $store = load_json_store();
    foreach ($store['tenants'] as $t) {
        if (($t['id'] ?? '') === $tenantId) return parse_tenant_branches_meta($t);
    }
    return parse_tenant_branches_meta($store['tenants'][0] ?? $store['tenant']);
}

function build_org_summaries(?PDO $pdo): array {
    if ($pdo) {
        $tenants = select_tenants_ordered($pdo);
        $out = [];
        foreach ($tenants as $row) {
            $t = map_tenant_row($row);
            $meta = parse_tenant_branches_meta($row);
            $nStmt = $pdo->prepare('SELECT username, display_name FROM users WHERE tenant_id = ? AND role = "super_admin" LIMIT 1');
            $nStmt->execute([$t['id']]);
            $nazim = $nStmt->fetch();

            $cStmt = $pdo->prepare('SELECT COUNT(*) FROM employees WHERE tenant_id = ?');
            $cStmt->execute([$t['id']]);
            $empCount = (int)$cStmt->fetchColumn();

            $dStmt = $pdo->prepare('SELECT COUNT(*) FROM biometric_devices WHERE tenant_id = ?');
            $dStmt->execute([$t['id']]);
            $devCount = (int)$dStmt->fetchColumn();

            $out[] = [
                'id' => $t['id'],
                'institutionName' => $t['institutionName'],
                'subdomain' => $t['subdomain'],
                'brand' => $t['brand'],
                'saasPlan' => $t['saasPlan'],
                'licenseExpiry' => $t['licenseExpiry'],
                'licenseStatus' => $t['licenseStatus'],
                'branches' => $t['branches'],
                'leavePolicy' => $t['leavePolicy'],
                'featureOverrides' => $t['featureOverrides'],
                'institutionAddress' => $t['institutionAddress'],
                'institutionPhone' => $t['institutionPhone'],
                'institutionEmail' => $t['institutionEmail'],
                'nazimUsername' => $nazim['username'] ?? null,
                'nazimDisplayName' => $nazim['display_name'] ?? null,
                'nazimIssuedPassword' => $meta['nazimIssuedPassword'] !== '' ? $meta['nazimIssuedPassword'] : null,
                'employeeCount' => $empCount,
                'deviceCount' => $devCount,
            ];
        }
        return $out;
    }

    $store = load_json_store();
    $out = [];
    foreach ($store['tenants'] as $row) {
        $t = map_tenant_row($row);
        $meta = parse_tenant_branches_meta($row);
        $nazim = null;
        foreach ($store['users'] as $u) {
            if (($u['tenant_id'] ?? $u['tenantId'] ?? 'tenant-1') === $t['id'] && ($u['role'] ?? '') === 'super_admin') {
                $nazim = $u;
                break;
            }
        }
        $empCount = 0;
        foreach ($store['employees'] as $e) {
            if (($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $t['id']) $empCount++;
        }
        $devCount = 0;
        foreach ($store['devices'] as $d) {
            if (($d['tenant_id'] ?? $d['tenantId'] ?? 'tenant-1') === $t['id']) $devCount++;
        }
        $issued = $meta['nazimIssuedPassword'] !== ''
            ? $meta['nazimIssuedPassword']
            : (string)($nazim['issued_password'] ?? '');
        $out[] = [
            'id' => $t['id'],
            'institutionName' => $t['institutionName'],
            'subdomain' => $t['subdomain'],
            'brand' => $t['brand'],
            'saasPlan' => $t['saasPlan'],
            'licenseExpiry' => $t['licenseExpiry'],
            'licenseStatus' => $t['licenseStatus'],
            'branches' => $t['branches'],
            'leavePolicy' => $t['leavePolicy'],
            'featureOverrides' => $t['featureOverrides'],
            'institutionAddress' => $t['institutionAddress'],
            'institutionPhone' => $t['institutionPhone'],
            'institutionEmail' => $t['institutionEmail'],
            'nazimUsername' => $nazim['username'] ?? null,
            'nazimDisplayName' => $nazim['display_name'] ?? null,
            'nazimIssuedPassword' => $issued !== '' ? $issued : null,
            'employeeCount' => $empCount,
            'deviceCount' => $devCount,
        ];
    }
    return $out;
}

function get_client_ip(): string {
    $raw = (string)($_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
    $first = trim(explode(',', $raw)[0]);
    return $first !== '' ? $first : '127.0.0.1';
}

function revoke_user_sessions(?PDO $pdo, string $userId): void {
    if ($userId === '') return;
    if ($pdo) {
        try {
            $rows = $pdo->query('SELECT token, user_json FROM api_sessions')->fetchAll();
            $delStmt = $pdo->prepare('DELETE FROM api_sessions WHERE token = ?');
            foreach ($rows as $r) {
                $u = json_decode((string)($r['user_json'] ?? '{}'), true);
                if (is_array($u) && (string)($u['id'] ?? '') === $userId) {
                    $delStmt->execute([$r['token']]);
                }
            }
        } catch (Throwable $e) {
            // ignore
        }
    }
    $store = load_json_store();
    $changed = false;
    foreach ($store['sessions'] as $tok => $sess) {
        if ((string)($sess['user']['id'] ?? '') === $userId) {
            unset($store['sessions'][$tok]);
            $changed = true;
        }
    }
    if ($changed) save_json_store($store);
}

function create_api_session(?PDO $pdo, array $user): string {
    revoke_user_sessions($pdo, (string)($user['id'] ?? ''));
    $token = bin2hex(random_bytes(24));
    $_SESSION['auth_user'] = $user;
    $_SESSION['last_activity'] = time();
    set_session_token_cookie($token, IDLE_TIMEOUT_SECONDS);

    if ($pdo) {
        try {
            $stmt = $pdo->prepare('INSERT INTO api_sessions (token, user_json, last_activity_at) VALUES (?, ?, UTC_TIMESTAMP())');
            $stmt->execute([$token, json_encode($user, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)]);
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

function update_session_tenant(?PDO $pdo, array &$user, string $tenantId): void {
    $user['tenantId'] = $tenantId;
    $_SESSION['auth_user'] = $user;
    $token = get_bearer_token();
    if ($token !== null) {
        if ($pdo) {
            try {
                $pdo->prepare('UPDATE api_sessions SET user_json = ?, last_activity_at = UTC_TIMESTAMP() WHERE token = ?')
                    ->execute([json_encode($user), $token]);
            } catch (Throwable $e) {
                // ignore
            }
        }
        $store = load_json_store();
        if (isset($store['sessions'][$token])) {
            $store['sessions'][$token]['user'] = $user;
            $store['sessions'][$token]['last_activity'] = time();
            save_json_store($store);
        }
    }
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

function require_operational_authority(array $user): void {
    require_authority($user);
    if (($user['role'] ?? '') === 'super_admin') {
        json_response([
            'error' => 'Super Admin (Nazim) is restricted to organization governance & setup. Delegate daily operations to Admin or Manager accounts.',
            'code' => 'GOVERNANCE_ROLE_ONLY',
        ], 403);
    }
}

function time_to_minutes(string $hhmm): int {
    $parts = explode(':', $hhmm);
    if (count($parts) < 2) return 0;
    return ((int)$parts[0]) * 60 + ((int)$parts[1]);
}

function compute_attendance_metrics(?string $signIn, ?string $signOut, ?array $shift, int $breakMinutes = 0, ?int $tenantGrace = null): array {
    if (!$signIn) {
        return ['workingMinutes' => 0, 'lateMinutes' => 0, 'overtimeMinutes' => 0, 'status' => 'Absent'];
    }
    $startMins = time_to_minutes((string)($shift['start_time'] ?? $shift['startTime'] ?? '09:00'));
    $endMins   = time_to_minutes((string)($shift['end_time'] ?? $shift['endTime'] ?? '17:00'));
    $shiftGrace = (int)($shift['grace_minutes'] ?? $shift['graceMinutes'] ?? ($tenantGrace ?? 10));
    $grace     = $tenantGrace !== null ? max($shiftGrace, $tenantGrace) : $shiftGrace;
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

function calculate_month_leave_breakdown(array $leaves, array $attLogs, string $month): array {
    $monthStart = $month . '-01';
    $daysInMonth = (int)date('t', strtotime($monthStart));
    $monthEnd = sprintf('%s-%02d', $month, $daysInMonth);

    $workedDates = [];
    foreach ($attLogs as $a) {
        $st = (string)($a['status'] ?? '');
        $d = (string)($a['attendance_date'] ?? $a['date'] ?? '');
        if ($d !== '' && in_array($st, ['Present', 'Late', 'Half Day'], true)) {
            $workedDates[$d] = true;
        }
    }

    $paidDates = [];
    $unpaidDates = [];
    foreach ($leaves as $lv) {
        if (($lv['status'] ?? '') !== 'Approved') continue;
        $from = (string)($lv['from_date'] ?? $lv['fromDate'] ?? '');
        $to   = (string)($lv['to_date'] ?? $lv['toDate'] ?? $from);
        if ($from === '') continue;
        if ($to === '' || $to < $from) $to = $from;

        $effStart = max($monthStart, $from);
        $effEnd   = min($monthEnd, $to);
        if ($effStart > $effEnd) continue;

        $isUnpaid = (($lv['leave_type'] ?? $lv['leaveType'] ?? 'Casual') === 'Unpaid');
        $cur = strtotime($effStart);
        $end = strtotime($effEnd);
        while ($cur !== false && $end !== false && $cur <= $end) {
            $ds = date('Y-m-d', $cur);
            if (!isset($workedDates[$ds])) {
                if ($isUnpaid) {
                    $unpaidDates[$ds] = true;
                } else {
                    $paidDates[$ds] = true;
                }
            }
            $cur += 86400;
        }
    }

    return [
        'paidLeaveDays' => (float)count($paidDates),
        'unpaidLeaveDays' => (float)count($unpaidDates),
    ];
}

function sync_approved_leave_to_attendance(?PDO $pdo, string $tenantId, string $empCode, string $fromDate, string $toDate, ?string $shiftId = null): void {
    if ($fromDate === '') return;
    if ($toDate === '' || $toDate < $fromDate) $toDate = $fromDate;
    $cur = strtotime($fromDate);
    $end = strtotime($toDate);
    if ($cur === false || $end === false) return;
    // Cap sync span to 60 days safety guard
    if (($end - $cur) > (60 * 86400)) return;

    if ($pdo) {
        $chk = $pdo->prepare('SELECT id, status FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ? LIMIT 1');
        $ins = $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source) VALUES (?, ?, ?, ?, ?, NULL, NULL, 0, 0, 0, 0, "On Leave", "Manual")');
        while ($cur <= $end) {
            $ds = date('Y-m-d', $cur);
            $chk->execute([$tenantId, $empCode, $ds]);
            if (!$chk->fetch()) {
                $ins->execute(['att-' . bin2hex(random_bytes(3)), $tenantId, $empCode, $ds, $shiftId ?: 'shift-morning']);
            }
            $cur += 86400;
        }
        return;
    }

    $store = load_json_store();
    $empName = $empCode;
    $empBranch = 'Main Campus';
    $empShift = $shiftId ?: 'shift-morning';
    foreach ($store['employees'] as $e) {
        if (($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $tenantId && strtoupper((string)($e['employee_id'] ?? $e['employeeId'] ?? '')) === strtoupper($empCode)) {
            $empName = (string)($e['name'] ?? $empCode);
            $empBranch = (string)($e['branch'] ?? 'Main Campus');
            $empShift = (string)($e['shift_id'] ?? $e['shiftId'] ?? $empShift);
            break;
        }
    }
    $changed = false;
    while ($cur <= $end) {
        $ds = date('Y-m-d', $cur);
        $exists = false;
        foreach ($store['attendance'] as $a) {
            if (($a['tenant_id'] ?? $a['tenantId'] ?? 'tenant-1') === $tenantId && strtoupper((string)($a['employeeId'] ?? '')) === strtoupper($empCode) && ($a['date'] ?? '') === $ds) {
                $exists = true;
                break;
            }
        }
        if (!$exists) {
            array_unshift($store['attendance'], [
                'id' => 'att-' . bin2hex(random_bytes(3)),
                'tenant_id' => $tenantId,
                'employeeId' => $empCode,
                'employeeName' => $empName,
                'biometricId' => '',
                'branch' => $empBranch,
                'date' => $ds,
                'shiftId' => $empShift,
                'signIn' => null,
                'signOut' => null,
                'breakMinutes' => 0,
                'workingMinutes' => 0,
                'lateMinutes' => 0,
                'overtimeMinutes' => 0,
                'status' => 'On Leave',
                'source' => 'Manual',
            ]);
            $changed = true;
        }
        $cur += 86400;
    }
    if ($changed) save_json_store($store);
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

function map_device_row(array $d, array $disabledIds = []): array {
    $rawStatus = (string)($d['status'] ?? 'Online');
    $isDisabled = $rawStatus === 'Disabled' || in_array((string)$d['id'], $disabledIds, true);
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
        'status' => $isDisabled ? 'Disabled' : $rawStatus,
        'totalPunchesSynced' => (int)($d['total_punches_synced'] ?? $d['totalPunchesSynced'] ?? 0),
    ];
}

function build_pdo_payroll_runs(PDO $pdo, string $tenantId = 'tenant-1', ?string $scopedEmpId = null): array {
    $runStmt = $pdo->prepare('SELECT * FROM payroll_runs WHERE tenant_id = ? ORDER BY month DESC');
    $runStmt->execute([$tenantId]);
    $runs = $runStmt->fetchAll();

    $empStmt = $pdo->prepare('SELECT employee_id, name, department, designation, branch, bank_name, account_no, ifsc, pan, uan, monthly_salary FROM employees WHERE tenant_id = ?');
    $empStmt->execute([$tenantId]);
    $empRows = $empStmt->fetchAll();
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

function build_json_payroll_run(string $month, string $ay, array $employees, array $attendance, array $leaves, array $tenant, string $generatedBy, string $status = 'Draft', array $existingItems = []): array {
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    $rules = $tenant['payrollRules'];
    $workingDays = max(1, (int)$rules['workingDaysPerMonth']);
    $tenantId = $tenant['id'] ?? 'tenant-1';
    $runId = $tenantId === 'tenant-1' ? "pay-{$month}" : "pay-{$tenantId}-{$month}";

    $exByEmp = [];
    foreach ($existingItems as $ei) {
        if (!empty($ei['employeeId'])) $exByEmp[$ei['employeeId']] = $ei;
    }

    $items = [];
    $totalGross = 0.0;
    $totalDed   = 0.0;
    $totalNet   = 0.0;

    foreach ($employees as $empRaw) {
        $emp = map_employee_row($empRaw);
        if ($emp['status'] !== 'Active') continue;
        $empCode = $emp['employeeId'];

        $mAtt = array_values(array_filter($attendance, static fn($a) => ($a['employeeId'] ?? '') === $empCode && str_starts_with((string)($a['date'] ?? ''), $month)));
        $empLvs = array_values(array_filter($leaves, static fn($lv) => ($lv['employeeId'] ?? '') === $empCode && ($lv['status'] ?? '') === 'Approved'));
        $lvBreakdown = calculate_month_leave_breakdown($empLvs, $mAtt, $month);
        $paidLeaveDays = $lvBreakdown['paidLeaveDays'];
        $unpaidLeaveDays = $lvBreakdown['unpaidLeaveDays'];

        $recPresent = 0.0;
        $markedWorkOrAbsentLogs = 0;
        $lateMin = 0;
        $otMin = 0;
        $tenantGrace = (int)($rules['lateGraceMinutes'] ?? 10);
        foreach ($mAtt as $l) {
            $st = (string)($l['status'] ?? '');
            if ($st === 'Present' || $st === 'Late') {
                $recPresent += 1.0;
                $markedWorkOrAbsentLogs++;
            } elseif ($st === 'Half Day') {
                $recPresent += 0.5;
                $markedWorkOrAbsentLogs++;
            } elseif ($st === 'Absent') {
                $markedWorkOrAbsentLogs++;
            }
            $lm = (int)($l['lateMinutes'] ?? 0);
            if ($lm > $tenantGrace) {
                $lateMin += $lm;
            }
            $otMin += (int)($l['overtimeMinutes'] ?? 0);
        }

        if ($markedWorkOrAbsentLogs > 0) {
            $presentDays = min((float)$workingDays, $recPresent);
            $leaveDays = min(max(0.0, (float)$workingDays - $presentDays), $paidLeaveDays);
            $absentDays = max(0.0, (float)$workingDays - $presentDays - $leaveDays);
        } else {
            $leaveDays = min((float)$workingDays, $paidLeaveDays);
            $absentDays = min(max(0.0, (float)$workingDays - $leaveDays), $unpaidLeaveDays);
            $presentDays = max(0.0, (float)$workingDays - $leaveDays - $absentDays);
        }

        $base = (float)$emp['monthlySalary'];
        $dailyRate = $base / $workingDays;
        $hourlyRate = $dailyRate / 8.0;
        $earnedBasic = round($dailyRate * ($presentDays + $leaveDays));

        $overtimePay = $caps['lateFineAndOvertime'] ? round(($otMin / 60.0) * $hourlyRate * (float)$rules['overtimeRateMultiplier']) : 0.0;
        $bonus       = (float)($exByEmp[$empCode]['bonusAllowance'] ?? 0);
        $lateFine    = $caps['lateFineAndOvertime'] ? round($lateMin * (float)$rules['lateFinePerMinute']) : 0.0;
        $advance     = (float)($exByEmp[$empCode]['advanceLoanDeduction'] ?? 0);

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

        $items[] = [
            'employeeId' => $empCode,
            'employeeName' => $emp['name'],
            'department' => $emp['department'],
            'designation' => $emp['designation'],
            'branch' => $emp['branch'],
            'bankName' => $emp['bankName'],
            'accountNo' => $emp['accountNo'],
            'ifsc' => $emp['ifsc'],
            'pan' => $emp['pan'],
            'uan' => $emp['uan'],
            'baseMonthlySalary' => $base,
            'presentDays' => $presentDays,
            'absentDays' => $absentDays,
            'leaveDays' => $leaveDays,
            'lateMinutes' => $lateMin,
            'overtimeMinutes' => $otMin,
            'earnedBasic' => $earnedBasic,
            'overtimePay' => $overtimePay,
            'bonusAllowance' => $bonus,
            'lateFineDeduction' => $lateFine,
            'advanceLoanDeduction' => $advance,
            'pfDeduction' => $pf,
            'esicDeduction' => $esic,
            'professionalTax' => $pt,
            'tdsDeduction' => $tds,
            'grossEarnings' => $gross,
            'totalDeductions' => $ded,
            'netPayable' => $net,
        ];
    }

    return [
        'id' => $runId,
        'tenant_id' => $tenantId,
        'month' => $month,
        'academicYear' => $ay,
        'status' => $status,
        'generatedBy' => $generatedBy,
        'generatedAt' => gmdate('c'),
        'reviewedBy' => null,
        'approvedBy' => $status === 'Approved' ? $generatedBy : null,
        'approvedAt' => $status === 'Approved' ? gmdate('c') : null,
        'totalGross' => $totalGross,
        'totalDeductions' => $totalDed,
        'totalNetPayable' => $totalNet,
        'items' => $items,
    ];
}

// =========================================================================
// PUBLIC ROUTES
// =========================================================================

function normalize_portal_host(string $raw): string {
    $first = strtolower(trim(explode(',', $raw)[0]));
    $first = (string)preg_replace('#^https?://#i', '', $first);
    $first = explode('/', $first)[0];
    $first = explode(':', $first)[0];
    return trim($first, '.');
}

function is_central_portal_host(string $rawHost): bool {
    $host = normalize_portal_host($rawHost);
    if ($host === '') return true;
    $withoutWww = (string)preg_replace('/^www\./', '', $host);
    if (
        $withoutWww === 'payroll.technoevident.tech' ||
        $withoutWww === 'localhost' ||
        $withoutWww === '127.0.0.1'
    ) {
        return true;
    }
    return str_ends_with($withoutWww, '.run.app') || str_ends_with($withoutWww, '.googleusercontent.com');
}

function find_custom_tenant_row_by_host(?PDO $pdo, string $rawHost): ?array {
    $host = normalize_portal_host($rawHost);
    if ($host === '' || is_central_portal_host($host)) return null;
    $withoutWww = (string)preg_replace('/^www\./', '', $host);
    if ($pdo) {
        $st = $pdo->query('SELECT * FROM tenants');
        foreach ($st->fetchAll() as $row) {
            $sub = (string)preg_replace('/^www\./', '', normalize_portal_host((string)($row['subdomain'] ?? '')));
            if ($sub !== '' && $sub !== 'payroll.technoevident.tech' && $sub === $withoutWww) {
                return $row;
            }
        }
        return null;
    }
    $store = load_json_store();
    foreach ($store['tenants'] ?? [] as $tRow) {
        $sub = (string)preg_replace('/^www\./', '', normalize_portal_host((string)($tRow['subdomain'] ?? '')));
        if ($sub !== '' && $sub !== 'payroll.technoevident.tech' && $sub === $withoutWww) {
            return $tRow;
        }
    }
    return null;
}

function employee_matches_portal_credential(array $emp, string $cred, string $credDigits): bool {
    $rawPhone = (string)($emp['phone'] ?? '');
    $phoneDigits = (string)preg_replace('/\D+/', '', $rawPhone);
    $validPinHash = !empty($emp['portal_pin_hash']) && verify_password_compat($cred, (string)$emp['portal_pin_hash']);
    $validPlainPin = !empty($emp['portalPin']) && hash_equals((string)$emp['portalPin'], $cred);
    $validPhoneLast4 = $phoneDigits !== '' && strlen($phoneDigits) >= 4 && hash_equals(substr($phoneDigits, -4), $cred);
    $validPhoneNorm = $phoneDigits !== '' && $credDigits !== '' && strlen($credDigits) >= 7 && ($phoneDigits === $credDigits || str_ends_with($phoneDigits, $credDigits));
    return $rawPhone === $cred || $validPhoneNorm || $validPinHash || $validPlainPin || $validPhoneLast4;
}

// 1. Public Brand Endpoint (matched by custom subdomain or neutral central hub)
if ($route === 'public/brand' && $method === 'GET') {
    $rawHost = (string)($_GET['host'] ?? $_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? '');
    $customRow = find_custom_tenant_row_by_host($pdo, $rawHost);
    if ($customRow) {
        $matched = map_tenant_row($customRow);
        json_response([
            'brand' => $matched['brand'],
            'subdomain' => $matched['subdomain'],
            'institutionName' => $matched['institutionName'],
            'isCentralDomain' => false,
        ]);
    }
    json_response([
        'brand' => 'TaleemPro',
        'subdomain' => 'payroll.technoevident.tech',
        'institutionName' => 'Techno Evident StaffPay',
        'isCentralDomain' => true,
    ]);
}

// 2. Authorities Login (/api/auth/user-login)
if ($route === 'auth/user-login' && $method === 'POST') {
    $username = sanitize_plain_text($input['username'] ?? '', 80);
    $password = (string)($input['password'] ?? '');
    if ($username === '' || $password === '') {
        json_response(['error' => 'Username and password are required.'], 400);
    }

    $clientIp = get_client_ip();
    $lockKey   = 'user:' . strtolower($username);
    $ipLockKey = 'user:ip:' . $clientIp;
    $remUser   = check_lockout_status($pdo, $lockKey);
    $remIp     = check_lockout_status($pdo, $ipLockKey);
    $remLock   = ($remUser !== null && $remIp !== null) ? max($remUser, $remIp) : ($remUser ?? $remIp);
    if ($remLock !== null) {
        $mins = (int)ceil($remLock / 60);
        json_response(['error' => "Account temporarily locked due to 5 failed attempts. Try again in {$mins} minute(s)."], 429);
    }

    $rawHost = (string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? '');
    $customRow = find_custom_tenant_row_by_host($pdo, $rawHost);
    $customTid = $customRow ? (string)($customRow['id'] ?? '') : null;

    $candidates = [];
    if ($pdo) {
        $uStmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1');
        $uStmt->execute([$username]);
        $candidates = $uStmt->fetchAll() ?: [];
    } else {
        $store = load_json_store();
        foreach ($store['users'] as $u) {
            if (strcasecmp((string)($u['username'] ?? ''), $username) === 0 && !empty($u['active'])) {
                $candidates[] = $u;
            }
        }
    }

    if ($customTid && count($candidates) > 1) {
        usort($candidates, static function ($a, $b) use ($customTid) {
            $aTid = (string)($a['tenant_id'] ?? $a['tenantId'] ?? 'tenant-1');
            $bTid = (string)($b['tenant_id'] ?? $b['tenantId'] ?? 'tenant-1');
            $aMatch = ($aTid === $customTid || ($a['role'] ?? '') === 'vendor') ? 0 : 1;
            $bMatch = ($bTid === $customTid || ($b['role'] ?? '') === 'vendor') ? 0 : 1;
            return $aMatch <=> $bMatch;
        });
    }

    $found = null;
    foreach ($candidates as $cand) {
        if (verify_password_compat($password, (string)($cand['password_hash'] ?? ''))) {
            $found = $cand;
            break;
        }
    }

    if (!$found) {
        $failUser = record_login_failure($pdo, $lockKey);
        $failIp   = record_login_failure($pdo, $ipLockKey);
        $isLocked = $failUser['locked'] || $failIp['locked'];
        $remaining = min($failUser['remaining'], $failIp['remaining']);
        write_audit_log($username, 'unknown', 'LOGIN_FAILED', 'Auth', $isLocked ? "Brute-force 30m lockout triggered for {$username} ({$clientIp})" : "Invalid authority credentials ({$remaining} left)", $isLocked ? 'Critical' : 'Warning');
        json_response([
            'error' => $isLocked
                ? 'Too many failed login attempts. Account & IP locked for 30 minutes.'
                : "Invalid username or password. {$remaining} attempt(s) remaining before 30-minute lockout.",
        ], $isLocked ? 429 : 401);
    }

    clear_login_failures($pdo, $lockKey);
    clear_login_failures($pdo, $ipLockKey);
    if ($pdo) {
        $pdo->prepare('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?')->execute([$found['id']]);
    } else {
        $store = load_json_store();
        foreach ($store['users'] as &$su) {
            if ($su['id'] === $found['id']) $su['last_login_at'] = gmdate('c');
        }
        unset($su);
        save_json_store($store);
    }

    $tenantId = (string)($found['tenant_id'] ?? $found['tenantId'] ?? 'tenant-1');
    $tenantObj = get_tenant_array($pdo, $tenantId);
    if ($found['role'] !== 'vendor' && in_array($tenantObj['licenseStatus'], ['On Hold', 'Suspended'], true)) {
        write_audit_log($found['username'], $found['role'], 'LOGIN_BLOCKED_HOLD', 'Auth', "Login blocked because {$tenantObj['institutionName']} is {$tenantObj['licenseStatus']}", 'Warning');
        json_response([
            'error' => "Organization account is currently {$tenantObj['licenseStatus']} pending subscription settlement. Please contact Techno Evident Support.",
            'code' => 'SUBSCRIPTION_HOLD',
        ], 403);
    }
    $authUser = [
        'id' => $found['id'],
        'username' => $found['username'],
        'displayName' => $found['display_name'],
        'role' => $found['role'],
        'portal' => 'user',
        'tenantId' => $tenantId,
        'branch' => $found['branch'] ?? 'Main Campus',
    ];
    $token = create_api_session($pdo, $authUser);
    write_audit_log($found['username'], $found['role'], 'LOGIN_SUCCESS', 'Auth', "Authority portal login ({$found['role']})", 'Info');
    json_response(['token' => $token, 'user' => $authUser, 'tenant' => $tenantObj]);
}

// 3. Employee Self-Service Login (/api/auth/staff-login)
if ($route === 'auth/staff-login' && $method === 'POST') {
    $empId = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $cred  = trim((string)($input['credential'] ?? ''));
    if ($empId === '' || $cred === '') {
        json_response(['error' => 'Employee ID and Mobile / PIN are required.'], 400);
    }

    $clientIp  = get_client_ip();
    $lockKey   = 'login:' . strtolower($empId);
    $ipLockKey = 'login:ip:' . $clientIp;
    $remEmp    = check_lockout_status($pdo, $lockKey);
    $remIp     = check_lockout_status($pdo, $ipLockKey);
    $remLock   = ($remEmp !== null && $remIp !== null) ? max($remEmp, $remIp) : ($remEmp ?? $remIp);
    if ($remLock !== null) {
        $mins = (int)ceil($remLock / 60);
        json_response(['error' => "Self-service login locked for {$mins} minute(s) after 5 failed attempts."], 429);
    }

    $rawHost = (string)($_SERVER['HTTP_X_FORWARDED_HOST'] ?? $_SERVER['HTTP_HOST'] ?? '');
    $customRow = find_custom_tenant_row_by_host($pdo, $rawHost);
    $hostTid = $customRow ? (string)($customRow['id'] ?? '') : null;

    $candidates = [];
    if ($pdo) {
        $stmt = $pdo->prepare('SELECT * FROM employees WHERE UPPER(employee_id) = ? AND status = "Active"');
        $stmt->execute([$empId]);
        $candidates = $stmt->fetchAll() ?: [];
    } else {
        $store = load_json_store();
        foreach ($store['employees'] as $e) {
            if (strtoupper((string)($e['employee_id'] ?? $e['employeeId'] ?? '')) === $empId && ($e['status'] ?? 'Active') === 'Active') {
                $candidates[] = $e;
            }
        }
    }

    if ($hostTid && count($candidates) > 1) {
        usort($candidates, static function ($a, $b) use ($hostTid) {
            $aTid = (string)($a['tenant_id'] ?? $a['tenantId'] ?? 'tenant-1');
            $bTid = (string)($b['tenant_id'] ?? $b['tenantId'] ?? 'tenant-1');
            $aMatch = $aTid === $hostTid ? 0 : 1;
            $bMatch = $bTid === $hostTid ? 0 : 1;
            return $aMatch <=> $bMatch;
        });
    }

    $credDigits = (string)preg_replace('/\D+/', '', $cred);
    $emp = null;
    foreach ($candidates as $cand) {
        if (employee_matches_portal_credential($cand, $cred, $credDigits)) {
            $emp = $cand;
            break;
        }
    }

    if (!$emp) {
        $failEmp = record_login_failure($pdo, $lockKey);
        $failIp  = record_login_failure($pdo, $ipLockKey);
        $isLocked = $failEmp['locked'] || $failIp['locked'];
        $remaining = min($failEmp['remaining'], $failIp['remaining']);
        write_audit_log($empId, 'employee', 'STAFF_LOGIN_FAILED', 'Auth', $isLocked ? "Brute-force 30m lockout triggered for {$empId} ({$clientIp})" : 'Invalid self-service credentials', $isLocked ? 'Critical' : 'Warning');
        json_response([
            'error' => $isLocked
                ? 'Too many failed attempts. Self-service login & IP locked for 30 minutes.'
                : "Invalid Employee ID or Mobile/PIN. {$remaining} attempt(s) remaining before 30-minute lockout.",
        ], $isLocked ? 429 : 401);
    }

    clear_login_failures($pdo, $lockKey);
    clear_login_failures($pdo, $ipLockKey);
    $tenantId = (string)($emp['tenant_id'] ?? $emp['tenantId'] ?? 'tenant-1');
    $tenantObj = get_tenant_array($pdo, $tenantId);
    if (in_array($tenantObj['licenseStatus'], ['On Hold', 'Suspended'], true)) {
        json_response([
            'error' => "Organization subscription is currently {$tenantObj['licenseStatus']}. Self-service portal access is paused until reactivated.",
            'code' => 'SUBSCRIPTION_HOLD',
        ], 403);
    }
    $authUser = [
        'id' => $emp['id'],
        'username' => $emp['employee_id'] ?? $emp['employeeId'],
        'displayName' => $emp['name'],
        'role' => 'employee',
        'portal' => 'login',
        'tenantId' => $tenantId,
        'employeeId' => $emp['employee_id'] ?? $emp['employeeId'],
        'department' => $emp['department'] ?? '',
        'designation' => $emp['designation'] ?? '',
        'branch' => $emp['branch'] ?? 'Main Campus',
    ];
    $token = create_api_session($pdo, $authUser);
    write_audit_log($authUser['employeeId'], 'employee', 'STAFF_LOGIN_SUCCESS', 'SelfService', "Employee self-service login ({$emp['name']})", 'Info');
    json_response(['token' => $token, 'user' => $authUser, 'tenant' => $tenantObj]);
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
    set_session_token_cookie('', -3600);
    session_unset();
    session_destroy();
    json_response(['ok' => true]);
}

// =========================================================================
// BIOMETRIC CLOUD PUSH WEBHOOK (/api/biometric_push.php) — Token Authenticated
// =========================================================================
if ($route === 'biometric_push.php' && $method === 'POST') {
    $serialNumber = trim((string)($input['serialNumber'] ?? ''));
    $headerToken  = trim((string)($_SERVER['HTTP_X_DEVICE_TOKEN'] ?? $input['pushToken'] ?? ''));
    $bioId        = trim((string)($input['biometricId'] ?? ''));
    $timestamp    = (string)($input['timestamp'] ?? '');

    if ($pdo) {
        $devStmt = $pdo->prepare('SELECT * FROM biometric_devices WHERE serial_number = ? OR push_token = ? LIMIT 1');
        $devStmt->execute([$serialNumber, $headerToken]);
        $dev = $devStmt->fetch();
        if (!$dev || ($headerToken !== '' && $dev['push_token'] !== $headerToken)) {
            json_response(['error' => 'Invalid Biometric Device Serial or Push Token.'], 401);
        }
        $tId = (string)$dev['tenant_id'];
        $tenant = get_tenant_array($pdo, $tId);
        $devMeta = get_tenant_raw_meta($pdo, $tId);
        if (in_array($tenant['licenseStatus'], ['On Hold', 'Suspended'], true)) {
            json_response(['error' => "Organization subscription is {$tenant['licenseStatus']}.", 'code' => 'SUBSCRIPTION_HOLD'], 403);
        }
        $isDevDisabled = in_array((string)($dev['status'] ?? 'Online'), ['Disabled', 'Offline'], true)
            || in_array((string)($dev['id'] ?? ''), $devMeta['disabledDeviceIds'], true);
        if ($isDevDisabled) {
            write_audit_log((string)$dev['serial_number'], 'biometric_device', 'BIOMETRIC_PUSH_BLOCKED', 'Biometric', "Blocked cloud push from disabled/offline device {$dev['serial_number']} (BioID {$bioId})", 'Warning');
            json_response([
                'error' => "Biometric device {$dev['serial_number']} is currently disabled/offline. Incoming punches are blocked.",
                'code' => 'DEVICE_DISABLED',
            ], 403);
        }
        $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
        if (empty($caps['biometricIntegration'])) {
            json_response(['error' => 'Biometric Cloud Push requires Advance Plan or a Custom Biometric Add-On.'], 403);
        }
        $empStmt = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ? AND biometric_id = ? AND status = "Active" LIMIT 1');
        $empStmt->execute([$tId, $bioId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => "No active employee mapped to Biometric ID \"{$bioId}\"."], 404);

        $parsedPunch = parse_punch_ist_datetime($timestamp);
        $dateStr = $parsedPunch['date'];
        $timeStr = $parsedPunch['time'];
        $tenantGrace = (int)($tenant['payrollRules']['lateGraceMinutes'] ?? 10);

        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
        $shStmt->execute([$emp['shift_id']]);
        $shift = $shStmt->fetch() ?: null;

        $attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ? LIMIT 1');
        $attStmt->execute([$tId, $emp['employee_id'], $dateStr]);
        $att = $attStmt->fetch();

        if ($att) {
            $punches = !empty($att['raw_punches_json']) ? json_decode((string)$att['raw_punches_json'], true) : [];
            if (!is_array($punches)) $punches = [];
            if (!empty($att['sign_in']) && !in_array($att['sign_in'], $punches, true)) $punches[] = $att['sign_in'];
            $punches[] = $timeStr;
            $punches = array_values(array_unique($punches));
            sort($punches);
            $signIn = $punches[0];
            $signOut = count($punches) > 1 ? $punches[count($punches) - 1] : null;
            $metrics = compute_attendance_metrics($signIn, $signOut, $shift, (int)$att['break_minutes'], $tenantGrace);
            $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ?, source = "Biometric Cloud", device_serial = ?, raw_punches_json = ? WHERE id = ?')
                ->execute([$signIn, $signOut, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $dev['serial_number'], json_encode($punches), $att['id']]);
            $attId = $att['id'];
        } else {
            $signIn = $timeStr;
            $signOut = null;
            $metrics = compute_attendance_metrics($signIn, null, $shift, (int)($shift['break_minutes'] ?? 0), $tenantGrace);
            $attId = 'att-' . bin2hex(random_bytes(3));
            $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source, device_serial, raw_punches_json) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, 0, ?, "Biometric Cloud", ?, ?)')
                ->execute([$attId, $tId, $emp['employee_id'], $dateStr, $emp['shift_id'], $signIn, (int)($shift['break_minutes'] ?? 0), $metrics['lateMinutes'], $metrics['status'], $dev['serial_number'], json_encode([$timeStr])]);
        }

        $pdo->prepare('UPDATE biometric_devices SET last_sync_at = UTC_TIMESTAMP(), total_punches_synced = total_punches_synced + 1 WHERE id = ?')
            ->execute([$dev['id']]);
        write_audit_log($dev['serial_number'], 'biometric_device', 'BIOMETRIC_CLOUD_PUSH', 'Biometric', "Live punch for {$emp['name']} (BioID {$bioId}) at {$dateStr} {$timeStr}", 'Info');
        json_response([
            'ok' => true,
            'attendance' => [
                'id' => $attId,
                'employeeId' => $emp['employee_id'],
                'employeeName' => $emp['name'],
                'date' => $dateStr,
                'signIn' => $signIn,
                'signOut' => $signOut,
                'lateMinutes' => $metrics['lateMinutes'],
                'overtimeMinutes' => $metrics['overtimeMinutes'],
                'status' => $metrics['status'],
                'source' => 'Biometric Cloud',
            ],
        ]);
    }
    json_response(['error' => 'Database unavailable'], 503);
}

// =========================================================================
// AUTHENTICATED ROUTES (30-min Idle Timeout & Subscription Hold Enforced)
// =========================================================================
$user = enforce_idle_session();
$activeTenantId = resolve_active_tenant_id($pdo, $user);

if (($user['role'] ?? '') !== 'vendor' && $route !== 'auth/logout') {
    $activeTenantGate = get_tenant_array($pdo, $activeTenantId);
    if (in_array($activeTenantGate['licenseStatus'], ['On Hold', 'Suspended'], true)) {
        json_response([
            'error' => "Organization subscription is currently {$activeTenantGate['licenseStatus']}. Please contact Techno Evident Support.",
            'code' => 'SUBSCRIPTION_HOLD',
        ], 403);
    }
}

if ($route === 'auth/me' && $method === 'GET') {
    $user['tenantId'] = $activeTenantId;
    $tenant = get_tenant_array($pdo, $activeTenantId);
    json_response(['user' => $user, 'tenant' => $tenant]);
}

// Bootstrap All Data (Tenant, Role & Plan Scoped)
if ($route === 'bootstrap' && $method === 'GET') {
    $tenant = get_tenant_array($pdo, $activeTenantId);
    if (($user['role'] ?? '') !== 'vendor' && in_array($tenant['licenseStatus'], ['On Hold', 'Suspended'], true)) {
        json_response([
            'error' => "Organization subscription is {$tenant['licenseStatus']}. Please contact Techno Evident Support.",
            'code' => 'SUBSCRIPTION_HOLD',
        ], 403);
    }
    $caps   = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    $metaBootstrap = get_tenant_raw_meta($pdo, $activeTenantId);

    if ($pdo) {
        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE tenant_id = ?');
        $shStmt->execute([$activeTenantId]);
        $shifts = array_map('map_shift_row', $shStmt->fetchAll());

        $empStmt = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ? ORDER BY employee_id ASC');
        $empStmt->execute([$activeTenantId]);
        $empRaw = $empStmt->fetchAll();
        $empById = [];
        foreach ($empRaw as $er) {
            $empById[$er['employee_id']] = $er;
        }

        if (($user['portal'] ?? '') === 'login' && !empty($user['employeeId'])) {
            $empId = (string)$user['employeeId'];
            $empRow = $empById[$empId] ?? null;

            $attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? ORDER BY attendance_date DESC LIMIT 120');
            $attStmt->execute([$activeTenantId, $empId]);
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

            $lvStmt = $pdo->prepare('SELECT * FROM leave_requests WHERE tenant_id = ? AND employee_id = ? ORDER BY applied_at DESC');
            $lvStmt->execute([$activeTenantId, $empId]);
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
                $wrStmt = $pdo->prepare('SELECT * FROM work_reports WHERE tenant_id = ? AND employee_id = ? ORDER BY submitted_at DESC');
                $wrStmt->execute([$activeTenantId, $empId]);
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
                'payrollRuns' => build_pdo_payroll_runs($pdo, $activeTenantId, $empId),
            ]);
        }

        $employees = array_map('map_employee_row', $empRaw);
        $devices = [];
        if ($caps['biometricIntegration']) {
            $devStmt = $pdo->prepare('SELECT * FROM biometric_devices WHERE tenant_id = ?');
            $devStmt->execute([$activeTenantId]);
            $disabledIds = $metaBootstrap['disabledDeviceIds'];
            $devices = array_map(static fn($d) => map_device_row($d, $disabledIds), $devStmt->fetchAll());
        }

        $attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE tenant_id = ? ORDER BY attendance_date DESC LIMIT 250');
        $attStmt->execute([$activeTenantId]);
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
        }, $attStmt->fetchAll());

        $corrections = [];
        if ($caps['attendanceCorrections']) {
            $corStmt = $pdo->prepare('SELECT c.*, a.attendance_date FROM attendance_corrections c INNER JOIN attendance_logs a ON c.attendance_id = a.id WHERE a.tenant_id = ? ORDER BY c.corrected_at DESC LIMIT 100');
            $corStmt->execute([$activeTenantId]);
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
            ], $corStmt->fetchAll());
        }

        $leaves = [];
        if ($caps['leaveManagement']) {
            $lvStmt = $pdo->prepare('SELECT * FROM leave_requests WHERE tenant_id = ? ORDER BY applied_at DESC LIMIT 150');
            $lvStmt->execute([$activeTenantId]);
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
            ], $lvStmt->fetchAll());
        }

        $workReports = [];
        if ($caps['dailyWorkReports']) {
            $wrStmt = $pdo->prepare('SELECT * FROM work_reports WHERE tenant_id = ? ORDER BY submitted_at DESC LIMIT 150');
            $wrStmt->execute([$activeTenantId]);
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
            ], $wrStmt->fetchAll());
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

        $staffAccounts = [];
        if ($user['role'] === 'vendor' || $user['role'] === 'super_admin') {
            $uStmt = $pdo->prepare('SELECT id, username, display_name, role, branch, active, last_login_at FROM users WHERE tenant_id = ?');
            $uStmt->execute([$activeTenantId]);
            $staffAccounts = array_map(static fn($u) => [
                'id' => $u['id'],
                'username' => $u['username'],
                'displayName' => $u['display_name'],
                'role' => $u['role'],
                'branch' => $u['branch'],
                'active' => (bool)$u['active'],
                'lastLoginAt' => $u['last_login_at'],
            ], $uStmt->fetchAll());
        }

        json_response([
            'tenant' => $tenant,
            'capabilities' => $caps,
            'organizations' => $user['role'] === 'vendor' ? build_org_summaries($pdo) : null,
            'shifts' => $shifts,
            'employees' => $employees,
            'devices' => $devices,
            'attendance' => $attendance,
            'corrections' => $corrections,
            'leaves' => $leaves,
            'workReports' => $workReports,
            'payrollRuns' => build_pdo_payroll_runs($pdo, $activeTenantId),
            'auditLogs' => $auditLogs,
            'staffAccounts' => $staffAccounts,
        ]);
    }

    // JSON Fallback Bootstrap
    $store = load_json_store();
    $tShifts = array_values(array_filter($store['shifts'], static fn($s) => ($s['tenant_id'] ?? $s['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tEmpsRaw = array_values(array_filter($store['employees'], static fn($e) => ($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $mappedEmps = array_map('map_employee_row', $tEmpsRaw);
    $tDevices = array_values(array_filter($store['devices'], static fn($d) => ($d['tenant_id'] ?? $d['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tAtt = array_values(array_filter($store['attendance'], static fn($a) => ($a['tenant_id'] ?? $a['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tCor = array_values(array_filter($store['corrections'], static fn($c) => ($c['tenant_id'] ?? $c['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tLeaves = array_values(array_filter($store['leaves'], static fn($l) => ($l['tenant_id'] ?? $l['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tReports = array_values(array_filter($store['work_reports'], static fn($w) => ($w['tenant_id'] ?? $w['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tRuns = array_values(array_filter($store['payroll_runs'], static fn($p) => ($p['tenant_id'] ?? $p['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tUsers = array_values(array_filter($store['users'], static fn($u) => ($u['tenant_id'] ?? $u['tenantId'] ?? 'tenant-1') === $activeTenantId));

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
            'shifts' => array_map('map_shift_row', $tShifts),
            'attendance' => array_values(array_filter($tAtt, static fn($a) => ($a['employeeId'] ?? '') === $empId)),
            'leaves' => array_values(array_filter($tLeaves, static fn($l) => ($l['employeeId'] ?? '') === $empId)),
            'workReports' => $caps['dailyWorkReports'] ? array_values(array_filter($tReports, static fn($w) => ($w['employeeId'] ?? '') === $empId)) : [],
            'payrollRuns' => array_map(static function ($run) use ($empId) {
                $run['items'] = array_values(array_filter($run['items'] ?? [], static fn($i) => ($i['employeeId'] ?? '') === $empId));
                return $run;
            }, $tRuns),
        ]);
    }
    json_response([
        'tenant' => $tenant,
        'capabilities' => $caps,
        'organizations' => $user['role'] === 'vendor' ? build_org_summaries(null) : null,
        'shifts' => array_map('map_shift_row', $tShifts),
        'employees' => $mappedEmps,
        'devices' => $caps['biometricIntegration'] ? array_map(static fn($d) => map_device_row($d, $metaBootstrap['disabledDeviceIds']), $tDevices) : [],
        'attendance' => $tAtt,
        'corrections' => $caps['attendanceCorrections'] ? $tCor : [],
        'leaves' => $caps['leaveManagement'] ? $tLeaves : [],
        'workReports' => $caps['dailyWorkReports'] ? $tReports : [],
        'payrollRuns' => $tRuns,
        'auditLogs' => $store['audit_logs'],
        'staffAccounts' => ($user['role'] === 'vendor' || $user['role'] === 'super_admin')
            ? array_map(static fn($u) => [
                'id' => $u['id'], 'username' => $u['username'], 'displayName' => $u['display_name'],
                'role' => $u['role'], 'branch' => $u['branch'], 'active' => (bool)$u['active'],
                'lastLoginAt' => $u['last_login_at'] ?? null,
            ], $tUsers)
            : [],
    ]);
}

// =========================================================================
// SUPREME VENDOR: MULTI-ORGANIZATION CLIENT ONBOARDING & SWITCHING
// =========================================================================
if ($route === 'organizations' && $method === 'GET') {
    require_authority($user);
    if ($user['role'] !== 'vendor') json_response(['error' => 'Only Supreme Vendor Admin can access organization directory.'], 403);
    json_response(['organizations' => build_org_summaries($pdo)]);
}

if ($route === 'organizations' && $method === 'POST') {
    require_authority($user);
    if ($user['role'] !== 'vendor') json_response(['error' => 'Only Supreme Vendor Admin can create client organizations.'], 403);

    $instName  = sanitize_plain_text($input['institutionName'] ?? '', 180);
    $subdomain = normalize_subdomain_host((string)($input['subdomain'] ?? ''));
    $brand     = in_array($input['brand'] ?? '', ['TaleemPro', 'EdSof', 'PhilSof'], true) ? $input['brand'] : 'TaleemPro';
    $plan      = in_array($input['saasPlan'] ?? '', ['Basic', 'Standard', 'Advance', 'Premium'], true) ? $input['saasPlan'] : 'Premium';
    $expiry    = trim((string)($input['licenseExpiry'] ?? '2027-03-31')) ?: '2027-03-31';
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $expiry)) {
        $expiry = '2027-03-31';
    }
    $licStatus = in_array($input['licenseStatus'] ?? '', ['Active', 'Expiring Soon', 'On Hold', 'Suspended'], true) ? $input['licenseStatus'] : 'Active';
    $branches  = (isset($input['branches']) && is_array($input['branches']) && count($input['branches']) > 0)
        ? array_values(array_filter(array_map(static fn($b) => sanitize_plain_text($b, 100), $input['branches'])))
        : ['Main Campus'];
    if (count($branches) === 0) $branches = ['Main Campus'];
    $addr      = sanitize_plain_text($input['institutionAddress'] ?? '', 350);
    $phone     = sanitize_plain_text($input['institutionPhone'] ?? '', 40);
    $rawEmail  = sanitize_plain_text($input['institutionEmail'] ?? '', 120);
    $email     = $rawEmail !== '' ? $rawEmail : "admin@{$subdomain}";
    $nazimUser = sanitize_plain_text($input['nazimUsername'] ?? '', 80);
    $rawNazimName = sanitize_plain_text($input['nazimDisplayName'] ?? '', 140);
    $nazimName = $rawNazimName !== '' ? $rawNazimName : "{$instName} (Nazim)";
    $nazimPass = trim((string)($input['nazimPassword'] ?? ''));
    $leavePolicy = default_leave_policy(is_array($input['leavePolicy'] ?? null) ? $input['leavePolicy'] : []);
    $featureOverrides = sanitize_feature_overrides($input['featureOverrides'] ?? []);
    $billingHold = ($licStatus === 'On Hold');

    if ($instName === '' || $subdomain === '' || $nazimUser === '') {
        json_response(['error' => 'Institution name, subdomain, and Nazim username are required.'], 400);
    }
    $pwErr = strong_password_error($nazimPass);
    if ($pwErr !== null) {
        json_response(['error' => $pwErr], 400);
    }

    $orgId = 'org-' . bin2hex(random_bytes(3));
    $usrId = 'usr-' . bin2hex(random_bytes(3));
    $shId  = 'shift-' . bin2hex(random_bytes(3));
    $hash  = password_hash($nazimPass, PASSWORD_BCRYPT);
    $branchesJson = encode_tenant_branches_meta($branches, $leavePolicy, $billingHold, $nazimPass, $featureOverrides, []);

    if ($pdo) {
        $chkSub = $pdo->prepare('SELECT id FROM tenants WHERE LOWER(subdomain) = ? LIMIT 1');
        $chkSub->execute([$subdomain]);
        if ($chkSub->fetch()) json_response(['error' => "Subdomain \"{$subdomain}\" is already registered to another organization."], 409);

        $chkUsr = $pdo->prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1');
        $chkUsr->execute([$nazimUser]);
        if ($chkUsr->fetch()) json_response(['error' => "Nazim username \"{$nazimUser}\" is already in use."], 409);

        // Pre-warm schema metadata and enum mapping outside the transaction
        get_table_columns($pdo, 'tenants');
        get_table_columns($pdo, 'users');
        get_table_columns($pdo, 'shifts');
        $dbLicStatus = db_license_column_value_for_pdo($pdo, $licStatus);

        $tenantInsertData = array_merge(default_tenant_seed(), [
            'id' => $orgId,
            'subdomain' => $subdomain,
            'brand' => $brand,
            'institution_name' => $instName,
            'institution_address' => $addr,
            'institution_phone' => $phone,
            'institution_email' => $email,
            'saas_plan' => $plan,
            'license_expiry' => $expiry,
            'license_status' => $dbLicStatus,
            'branches_json' => $branchesJson,
            'branches' => json_encode(array_values($branches), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
            'late_grace_minutes' => 10,
        ]);

        try {
            $pdo->beginTransaction();
            pdo_insert_filtered($pdo, 'tenants', $tenantInsertData);
            pdo_insert_filtered($pdo, 'users', [
                'id' => $usrId,
                'tenant_id' => $orgId,
                'username' => $nazimUser,
                'display_name' => $nazimName,
                'role' => 'super_admin',
                'password_hash' => $hash,
                'branch' => $branches[0],
                'active' => 1,
            ]);
            pdo_insert_filtered($pdo, 'shifts', [
                'id' => $shId,
                'tenant_id' => $orgId,
                'name' => 'Morning Shift',
                'code' => 'MRN-01',
                'start_time' => '08:30',
                'end_time' => '15:30',
                'grace_minutes' => 10,
                'break_minutes' => 30,
                'half_day_hours' => 3.50,
                'full_day_hours' => 7.00,
                'branch' => $branches[0],
            ]);
            $pdo->commit();
            save_tenant_meta_entry($orgId, $branches, $leavePolicy, $billingHold, $nazimPass, $featureOverrides, []);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            json_response(['error' => 'Could not save client organization in MySQL: ' . $e->getMessage()], 500);
        }
    } else {
        $store = load_json_store();
        foreach ($store['tenants'] as $t) {
            if (strtolower((string)($t['subdomain'] ?? '')) === $subdomain) json_response(['error' => 'Subdomain already registered to another organization.'], 409);
        }
        foreach ($store['users'] as $u) {
            if (strcasecmp($u['username'], $nazimUser) === 0) json_response(['error' => 'Nazim username is already in use.'], 409);
        }
        $store['tenants'][] = default_tenant_seed([
            'id' => $orgId, 'subdomain' => $subdomain, 'brand' => $brand,
            'institution_name' => $instName, 'institution_address' => $addr,
            'institution_phone' => $phone, 'institution_email' => $email,
            'saas_plan' => $plan, 'license_expiry' => $expiry, 'license_status' => $licStatus,
            'branches' => $branches, 'leave_policy' => $leavePolicy,
            'feature_overrides' => $featureOverrides, 'disabled_device_ids' => [],
            'billing_hold' => $billingHold, 'nazim_issued_password' => $nazimPass,
        ]);
        $store['users'][] = [
            'id' => $usrId, 'tenant_id' => $orgId, 'username' => $nazimUser,
            'display_name' => $nazimName, 'role' => 'super_admin',
            'password_hash' => $hash, 'issued_password' => $nazimPass, 'branch' => $branches[0], 'active' => 1,
        ];
        $store['shifts'][] = [
            'id' => $shId, 'tenant_id' => $orgId, 'name' => 'Morning Shift', 'code' => 'MRN-01',
            'start_time' => '08:30', 'end_time' => '15:30', 'grace_minutes' => 10,
            'break_minutes' => 30, 'half_day_hours' => 3.5, 'full_day_hours' => 7.0, 'branch' => $branches[0],
        ];
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'ORGANIZATION_CREATED', 'Supreme Vendor', "Created client organization \"{$instName}\" ({$subdomain}, {$plan}) with Nazim \"{$nazimUser}\"", 'Warning');
    $orgs = build_org_summaries($pdo);
    $created = null;
    foreach ($orgs as $o) {
        if ($o['id'] === $orgId) { $created = $o; break; }
    }
    json_response(['organization' => $created]);
}

if (preg_match('#^organizations/([^/]+)/switch$#', $route, $m) && $method === 'POST') {
    require_authority($user);
    if ($user['role'] !== 'vendor') json_response(['error' => 'Only Supreme Vendor Admin can switch organizations.'], 403);
    $targetId = $m[1];
    $target = get_tenant_array($pdo, $targetId);
    if ($target['id'] !== $targetId) json_response(['error' => 'Organization not found.'], 404);
    update_session_tenant($pdo, $user, $targetId);
    write_audit_log($user['username'], $user['role'], 'ORGANIZATION_SWITCHED', 'Supreme Vendor', "Switched active workspace to \"{$target['institutionName']}\" ({$targetId})", 'Info');
    json_response(['ok' => true, 'tenant' => $target]);
}

if (
    (preg_match('#^organizations/([^/]+)$#', $route, $m) && $method === 'PUT') ||
    (preg_match('#^organizations/([^/]+)/update$#', $route, $m) && $method === 'POST')
) {
    require_authority($user);
    if ($user['role'] !== 'vendor') json_response(['error' => 'Only Supreme Vendor Admin can edit client organizations.'], 403);
    $targetId = $m[1];
    $cur = get_tenant_array($pdo, $targetId);
    if ($cur['id'] !== $targetId) json_response(['error' => 'Organization not found.'], 404);
    $curMeta = get_tenant_raw_meta($pdo, $targetId);

    $instName  = sanitize_plain_text($input['institutionName'] ?? $cur['institutionName'], 180) ?: $cur['institutionName'];
    $subdomain = normalize_subdomain_host((string)($input['subdomain'] ?? $cur['subdomain'])) ?: $cur['subdomain'];
    $brand     = in_array($input['brand'] ?? '', ['TaleemPro', 'EdSof', 'PhilSof'], true) ? $input['brand'] : $cur['brand'];
    $plan      = in_array($input['saasPlan'] ?? '', ['Basic', 'Standard', 'Advance', 'Premium'], true) ? $input['saasPlan'] : $cur['saasPlan'];
    $expiry    = trim((string)($input['licenseExpiry'] ?? $cur['licenseExpiry'])) ?: $cur['licenseExpiry'];
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $expiry)) {
        $expiry = $cur['licenseExpiry'];
    }
    $licStatus = in_array($input['licenseStatus'] ?? '', ['Active', 'Expiring Soon', 'On Hold', 'Suspended'], true) ? $input['licenseStatus'] : $cur['licenseStatus'];
    $addr      = array_key_exists('institutionAddress', $input) ? sanitize_plain_text($input['institutionAddress'], 350) : $cur['institutionAddress'];
    $phone     = array_key_exists('institutionPhone', $input) ? sanitize_plain_text($input['institutionPhone'], 40) : $cur['institutionPhone'];
    $email     = array_key_exists('institutionEmail', $input) ? sanitize_plain_text($input['institutionEmail'], 120) : $cur['institutionEmail'];
    $branches  = (isset($input['branches']) && is_array($input['branches']) && count($input['branches']) > 0)
        ? array_values(array_filter(array_map(static fn($b) => sanitize_plain_text($b, 100), $input['branches'])))
        : $cur['branches'];
    if (count($branches) === 0) $branches = $cur['branches'];
    $leavePolicy = is_array($input['leavePolicy'] ?? null)
        ? default_leave_policy(array_merge($curMeta['leavePolicy'], $input['leavePolicy']))
        : $curMeta['leavePolicy'];
    $featureOverrides = array_key_exists('featureOverrides', $input)
        ? sanitize_feature_overrides($input['featureOverrides'])
        : $curMeta['featureOverrides'];
    $billingHold = ($licStatus === 'On Hold');
    $nextPassRaw = trim((string)($input['nazimNewPassword'] ?? $input['nazimPassword'] ?? ''));
    if ($nextPassRaw !== '') {
        $pwErr = strong_password_error($nextPassRaw);
        if ($pwErr !== null) json_response(['error' => $pwErr], 400);
    }
    $issuedPass = $nextPassRaw !== '' ? $nextPassRaw : $curMeta['nazimIssuedPassword'];
    $branchesJson = encode_tenant_branches_meta($branches, $leavePolicy, $billingHold, $issuedPass, $featureOverrides, $curMeta['disabledDeviceIds']);

    if ($pdo) {
        $chkSub = $pdo->prepare('SELECT id FROM tenants WHERE id <> ? AND LOWER(subdomain) = ? LIMIT 1');
        $chkSub->execute([$targetId, $subdomain]);
        if ($chkSub->fetch()) json_response(['error' => "Subdomain \"{$subdomain}\" already belongs to another organization."], 409);

        get_table_columns($pdo, 'tenants');
        get_table_columns($pdo, 'users');
        $dbLicStatus = db_license_column_value_for_pdo($pdo, $licStatus);
        $revokeNazimId = null;

        try {
            $pdo->beginTransaction();
            pdo_update_filtered($pdo, 'tenants', [
                'institution_name' => $instName,
                'subdomain' => $subdomain,
                'brand' => $brand,
                'saas_plan' => $plan,
                'license_expiry' => $expiry,
                'license_status' => $dbLicStatus,
                'institution_address' => $addr,
                'institution_phone' => $phone,
                'institution_email' => $email,
                'branches_json' => $branchesJson,
                'branches' => json_encode(array_values($branches), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
            ], ['id' => $targetId]);

            $nazimStmt = $pdo->prepare('SELECT id FROM users WHERE tenant_id = ? AND role = "super_admin" LIMIT 1');
            $nazimStmt->execute([$targetId]);
            $nazimId = $nazimStmt->fetchColumn();
            if ($nazimId) {
                $userUpdates = [];
                if (!empty($input['nazimUsername']) && trim((string)$input['nazimUsername']) !== '') {
                    $nu = sanitize_plain_text($input['nazimUsername'], 80);
                    $dup = $pdo->prepare('SELECT id FROM users WHERE id <> ? AND LOWER(username) = LOWER(?) LIMIT 1');
                    $dup->execute([$nazimId, $nu]);
                    if ($dup->fetch()) {
                        $pdo->rollBack();
                        json_response(['error' => "Nazim username \"{$nu}\" already exists."], 409);
                    }
                    $userUpdates['username'] = $nu;
                }
                if (!empty($input['nazimDisplayName']) && trim((string)$input['nazimDisplayName']) !== '') {
                    $userUpdates['display_name'] = sanitize_plain_text($input['nazimDisplayName'], 140);
                }
                if ($nextPassRaw !== '') {
                    $userUpdates['password_hash'] = password_hash($nextPassRaw, PASSWORD_BCRYPT);
                    $revokeNazimId = (string)$nazimId;
                }
                if (!empty($userUpdates)) {
                    pdo_update_filtered($pdo, 'users', $userUpdates, ['id' => $nazimId]);
                }
            } elseif (!empty($input['nazimUsername']) && trim((string)$input['nazimUsername']) !== '' && $nextPassRaw !== '') {
                $nu = sanitize_plain_text($input['nazimUsername'], 80);
                $dup = $pdo->prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1');
                $dup->execute([$nu]);
                if ($dup->fetch()) {
                    $pdo->rollBack();
                    json_response(['error' => "Nazim username \"{$nu}\" already exists."], 409);
                }
                $nd = sanitize_plain_text($input['nazimDisplayName'] ?? '', 140) ?: "{$instName} (Nazim)";
                pdo_insert_filtered($pdo, 'users', [
                    'id' => 'usr-' . bin2hex(random_bytes(3)),
                    'tenant_id' => $targetId,
                    'username' => $nu,
                    'display_name' => $nd,
                    'role' => 'super_admin',
                    'password_hash' => password_hash($nextPassRaw, PASSWORD_BCRYPT),
                    'branch' => $branches[0],
                    'active' => 1,
                ]);
            }
            $pdo->commit();
            save_tenant_meta_entry($targetId, $branches, $leavePolicy, $billingHold, $issuedPass, $featureOverrides, $curMeta['disabledDeviceIds']);
            if ($revokeNazimId) revoke_user_sessions($pdo, $revokeNazimId);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            json_response(['error' => 'Could not update organization in MySQL: ' . $e->getMessage()], 500);
        }
    } else {
        $store = load_json_store();
        foreach ($store['tenants'] as $t) {
            if (($t['id'] ?? '') !== $targetId && strtolower((string)($t['subdomain'] ?? '')) === $subdomain) {
                json_response(['error' => 'Subdomain already belongs to another organization.'], 409);
            }
        }
        foreach ($store['tenants'] as &$t) {
            if (($t['id'] ?? '') === $targetId) {
                $t['institution_name'] = $instName;
                $t['subdomain'] = $subdomain;
                $t['brand'] = $brand;
                $t['saas_plan'] = $plan;
                $t['license_expiry'] = $expiry;
                $t['license_status'] = $licStatus;
                $t['institution_address'] = $addr;
                $t['institution_phone'] = $phone;
                $t['institution_email'] = $email;
                $t['branches'] = $branches;
                $t['leave_policy'] = $leavePolicy;
                $t['feature_overrides'] = $featureOverrides;
                $t['billing_hold'] = $billingHold;
                $t['nazim_issued_password'] = $issuedPass;
                if ($targetId === 'tenant-1') $store['tenant'] = $t;
                break;
            }
        }
        unset($t);
        $revokeJsonNazimId = null;
        foreach ($store['users'] as &$su) {
            if (($su['tenant_id'] ?? $su['tenantId'] ?? 'tenant-1') === $targetId && ($su['role'] ?? '') === 'super_admin') {
                if (!empty($input['nazimUsername'])) $su['username'] = sanitize_plain_text($input['nazimUsername'], 80);
                if (!empty($input['nazimDisplayName'])) $su['display_name'] = sanitize_plain_text($input['nazimDisplayName'], 140);
                if ($nextPassRaw !== '') {
                    $su['password_hash'] = password_hash($nextPassRaw, PASSWORD_BCRYPT);
                    $su['issued_password'] = $nextPassRaw;
                    $revokeJsonNazimId = (string)$su['id'];
                }
            }
        }
        unset($su);
        save_json_store($store);
        if ($revokeJsonNazimId) revoke_user_sessions(null, $revokeJsonNazimId);
    }

    write_audit_log($user['username'], $user['role'], 'ORGANIZATION_UPDATED', 'Supreme Vendor', "Updated organization \"{$instName}\" ({$subdomain}, {$plan}, {$licStatus})", 'Warning');
    $orgs = build_org_summaries($pdo);
    $updatedOrg = null;
    foreach ($orgs as $o) {
        if ($o['id'] === $targetId) { $updatedOrg = $o; break; }
    }
    json_response(['organization' => $updatedOrg, 'tenant' => get_tenant_array($pdo, $targetId)]);
}

if (
    (preg_match('#^organizations/([^/]+)$#', $route, $m) && $method === 'DELETE') ||
    (preg_match('#^organizations/([^/]+)/delete$#', $route, $m) && $method === 'POST')
) {
    require_authority($user);
    if ($user['role'] !== 'vendor') json_response(['error' => 'Only Supreme Vendor Admin can delete organizations.'], 403);
    $targetId = $m[1];
    if ($targetId === 'tenant-1') json_response(['error' => 'Primary platform organization cannot be deleted.'], 400);

    if ($pdo) {
        $pdo->prepare('DELETE c FROM attendance_corrections c INNER JOIN attendance_logs a ON c.attendance_id = a.id WHERE a.tenant_id = ?')->execute([$targetId]);
        $pdo->prepare('DELETE FROM payroll_runs WHERE tenant_id = ?')->execute([$targetId]);
        $pdo->prepare('DELETE FROM leave_requests WHERE tenant_id = ?')->execute([$targetId]);
        $pdo->prepare('DELETE FROM work_reports WHERE tenant_id = ?')->execute([$targetId]);
        $pdo->prepare('DELETE FROM tenants WHERE id = ?')->execute([$targetId]);
        delete_tenant_meta_entry($targetId);
    } else {
        $store = load_json_store();
        $store['tenants'] = array_values(array_filter($store['tenants'], static fn($t) => ($t['id'] ?? '') !== $targetId));
        foreach (['users', 'shifts', 'employees', 'devices', 'attendance', 'corrections', 'leaves', 'work_reports', 'payroll_runs'] as $bucket) {
            $store[$bucket] = array_values(array_filter($store[$bucket], static fn($rec) => ($rec['tenant_id'] ?? $rec['tenantId'] ?? 'tenant-1') !== $targetId));
        }
        save_json_store($store);
        delete_tenant_meta_entry($targetId);
    }
    if ($activeTenantId === $targetId) {
        update_session_tenant($pdo, $user, 'tenant-1');
    }
    write_audit_log($user['username'], $user['role'], 'ORGANIZATION_DELETED', 'Supreme Vendor', "Deleted client organization ({$targetId})", 'Critical');
    json_response(['ok' => true]);
}

// =========================================================================
// SUPREME VENDOR: PUT /api/tenant (Active Tenant)
// =========================================================================
if ($route === 'tenant' && $method === 'PUT') {
    require_authority($user);
    if ($user['role'] !== 'vendor') {
        json_response(['error' => 'Only Supreme Vendor Admin can modify licensing & SaaS plans.'], 403);
    }
    $cur = get_tenant_array($pdo, $activeTenantId);
    $curMeta = get_tenant_raw_meta($pdo, $activeTenantId);
    $instName  = sanitize_plain_text($input['institutionName'] ?? $cur['institutionName'], 180) ?: $cur['institutionName'];
    $subdomain = normalize_subdomain_host((string)($input['subdomain'] ?? $cur['subdomain'])) ?: $cur['subdomain'];
    $brand     = in_array($input['brand'] ?? '', ['TaleemPro', 'EdSof', 'PhilSof'], true) ? $input['brand'] : $cur['brand'];
    $plan      = in_array($input['saasPlan'] ?? '', ['Basic', 'Standard', 'Advance', 'Premium'], true) ? $input['saasPlan'] : $cur['saasPlan'];
    $expiry    = trim((string)($input['licenseExpiry'] ?? $cur['licenseExpiry'])) ?: $cur['licenseExpiry'];
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $expiry)) {
        $expiry = $cur['licenseExpiry'];
    }
    $licStatus = in_array($input['licenseStatus'] ?? '', ['Active', 'Expiring Soon', 'On Hold', 'Suspended'], true) ? $input['licenseStatus'] : $cur['licenseStatus'];
    $addr      = array_key_exists('institutionAddress', $input) ? sanitize_plain_text($input['institutionAddress'], 350) : $cur['institutionAddress'];
    $phone     = array_key_exists('institutionPhone', $input) ? sanitize_plain_text($input['institutionPhone'], 40) : $cur['institutionPhone'];
    $email     = array_key_exists('institutionEmail', $input) ? sanitize_plain_text($input['institutionEmail'], 120) : $cur['institutionEmail'];
    $branches  = (isset($input['branches']) && is_array($input['branches']) && count($input['branches']) > 0)
        ? array_values(array_filter(array_map(static fn($b) => sanitize_plain_text($b, 100), $input['branches'])))
        : $cur['branches'];
    if (count($branches) === 0) $branches = $cur['branches'];
    $leavePolicy = is_array($input['leavePolicy'] ?? null)
        ? default_leave_policy(array_merge($curMeta['leavePolicy'], $input['leavePolicy']))
        : $curMeta['leavePolicy'];
    $featureOverrides = array_key_exists('featureOverrides', $input)
        ? sanitize_feature_overrides($input['featureOverrides'])
        : $curMeta['featureOverrides'];
    $billingHold = ($licStatus === 'On Hold');
    $nextPassRaw = trim((string)($input['nazimNewPassword'] ?? $input['nazimPassword'] ?? ''));
    if ($nextPassRaw !== '') {
        $pwErr = strong_password_error($nextPassRaw);
        if ($pwErr !== null) json_response(['error' => $pwErr], 400);
    }
    $issuedPass = $nextPassRaw !== '' ? $nextPassRaw : $curMeta['nazimIssuedPassword'];
    $branchesJson = encode_tenant_branches_meta($branches, $leavePolicy, $billingHold, $issuedPass, $featureOverrides, $curMeta['disabledDeviceIds']);

    if ($pdo) {
        $chkSub = $pdo->prepare('SELECT id FROM tenants WHERE id <> ? AND LOWER(subdomain) = ? LIMIT 1');
        $chkSub->execute([$activeTenantId, $subdomain]);
        if ($chkSub->fetch()) json_response(['error' => "Subdomain \"{$subdomain}\" already belongs to another organization."], 409);

        get_table_columns($pdo, 'tenants');
        get_table_columns($pdo, 'users');
        $dbLicStatus = db_license_column_value_for_pdo($pdo, $licStatus);
        $revokeNazimId = null;

        try {
            $pdo->beginTransaction();
            pdo_update_filtered($pdo, 'tenants', [
                'institution_name' => $instName,
                'brand' => $brand,
                'saas_plan' => $plan,
                'subdomain' => $subdomain,
                'license_expiry' => $expiry,
                'license_status' => $dbLicStatus,
                'institution_address' => $addr,
                'institution_phone' => $phone,
                'institution_email' => $email,
                'branches_json' => $branchesJson,
                'branches' => json_encode(array_values($branches), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
            ], ['id' => $activeTenantId]);

            $nazimStmt = $pdo->prepare('SELECT id FROM users WHERE tenant_id = ? AND role = "super_admin" LIMIT 1');
            $nazimStmt->execute([$activeTenantId]);
            $nazimId = $nazimStmt->fetchColumn();
            if ($nazimId) {
                $userUpdates = [];
                if (!empty($input['nazimUsername']) && trim((string)$input['nazimUsername']) !== '') {
                    $nu = sanitize_plain_text($input['nazimUsername'], 80);
                    $dup = $pdo->prepare('SELECT id FROM users WHERE id <> ? AND LOWER(username) = LOWER(?) LIMIT 1');
                    $dup->execute([$nazimId, $nu]);
                    if ($dup->fetch()) {
                        $pdo->rollBack();
                        json_response(['error' => "Nazim username \"{$nu}\" already exists."], 409);
                    }
                    $userUpdates['username'] = $nu;
                }
                if (!empty($input['nazimDisplayName']) && trim((string)$input['nazimDisplayName']) !== '') {
                    $userUpdates['display_name'] = sanitize_plain_text($input['nazimDisplayName'], 140);
                }
                if ($nextPassRaw !== '') {
                    $userUpdates['password_hash'] = password_hash($nextPassRaw, PASSWORD_BCRYPT);
                    $revokeNazimId = (string)$nazimId;
                }
                if (!empty($userUpdates)) {
                    pdo_update_filtered($pdo, 'users', $userUpdates, ['id' => $nazimId]);
                }
            } elseif (!empty($input['nazimUsername']) && trim((string)$input['nazimUsername']) !== '' && $nextPassRaw !== '') {
                $nu = sanitize_plain_text($input['nazimUsername'], 80);
                $dup = $pdo->prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1');
                $dup->execute([$nu]);
                if ($dup->fetch()) {
                    $pdo->rollBack();
                    json_response(['error' => "Nazim username \"{$nu}\" already exists."], 409);
                }
                $nd = sanitize_plain_text($input['nazimDisplayName'] ?? '', 140) ?: "{$instName} (Nazim)";
                pdo_insert_filtered($pdo, 'users', [
                    'id' => 'usr-' . bin2hex(random_bytes(3)),
                    'tenant_id' => $activeTenantId,
                    'username' => $nu,
                    'display_name' => $nd,
                    'role' => 'super_admin',
                    'password_hash' => password_hash($nextPassRaw, PASSWORD_BCRYPT),
                    'branch' => $branches[0],
                    'active' => 1,
                ]);
            }
            $pdo->commit();
            save_tenant_meta_entry($activeTenantId, $branches, $leavePolicy, $billingHold, $issuedPass, $featureOverrides, $curMeta['disabledDeviceIds']);
            if ($revokeNazimId) revoke_user_sessions($pdo, $revokeNazimId);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            json_response(['error' => 'Could not update tenant in MySQL: ' . $e->getMessage()], 500);
        }
    } else {
        $store = load_json_store();
        foreach ($store['tenants'] as &$t) {
            if (($t['id'] ?? '') === $activeTenantId) {
                $t['institution_name'] = $instName;
                $t['brand'] = $brand;
                $t['saas_plan'] = $plan;
                $t['subdomain'] = $subdomain;
                $t['license_expiry'] = $expiry;
                $t['license_status'] = $licStatus;
                $t['institution_address'] = $addr;
                $t['institution_phone'] = $phone;
                $t['institution_email'] = $email;
                $t['branches'] = $branches;
                $t['leave_policy'] = $leavePolicy;
                $t['feature_overrides'] = $featureOverrides;
                $t['billing_hold'] = $billingHold;
                $t['nazim_issued_password'] = $issuedPass;
                if ($activeTenantId === 'tenant-1') $store['tenant'] = $t;
                break;
            }
        }
        unset($t);
        $revokeJsonNazimId = null;
        foreach ($store['users'] as &$su) {
            if (($su['tenant_id'] ?? $su['tenantId'] ?? 'tenant-1') === $activeTenantId && ($su['role'] ?? '') === 'super_admin') {
                if (!empty($input['nazimUsername'])) $su['username'] = sanitize_plain_text($input['nazimUsername'], 80);
                if (!empty($input['nazimDisplayName'])) $su['display_name'] = sanitize_plain_text($input['nazimDisplayName'], 140);
                if ($nextPassRaw !== '') {
                    $su['password_hash'] = password_hash($nextPassRaw, PASSWORD_BCRYPT);
                    $su['issued_password'] = $nextPassRaw;
                    $revokeJsonNazimId = (string)$su['id'];
                }
            }
        }
        unset($su);
        save_json_store($store);
        if ($revokeJsonNazimId) revoke_user_sessions(null, $revokeJsonNazimId);
    }
    $t = get_tenant_array($pdo, $activeTenantId);
    write_audit_log($user['username'], $user['role'], 'TENANT_PLAN_UPDATED', 'Supreme Vendor', "Org={$t['institutionName']}, Plan={$t['saasPlan']}, Brand={$t['brand']}, Subdomain={$t['subdomain']}", 'Warning');
    json_response(['tenant' => $t, 'capabilities' => build_capabilities($t['saasPlan'], $t['featureOverrides'] ?? [])]);
}

// =========================================================================
// SETTINGS: PUT /api/settings
// =========================================================================
if ($route === 'settings' && $method === 'PUT') {
    require_authority($user);
    if ($user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
        json_response(['error' => 'Super Admin (Nazim) privileges required.'], 403);
    }
    $cur = get_tenant_array($pdo, $activeTenantId);
    $curMeta = get_tenant_raw_meta($pdo, $activeTenantId);
    $instName  = sanitize_plain_text($input['institutionName'] ?? $cur['institutionName'], 180) ?: $cur['institutionName'];
    $instAddr  = sanitize_plain_text($input['institutionAddress'] ?? $cur['institutionAddress'], 350);
    $instPhone = sanitize_plain_text($input['institutionPhone'] ?? $cur['institutionPhone'], 40);
    $instEmail = sanitize_plain_text($input['institutionEmail'] ?? $cur['institutionEmail'], 120);
    $branches  = (isset($input['branches']) && is_array($input['branches']))
        ? array_values(array_filter(array_map(static fn($b) => sanitize_plain_text($b, 100), $input['branches'])))
        : $cur['branches'];
    if (count($branches) === 0) $branches = $cur['branches'];
    $leavePolicy = is_array($input['leavePolicy'] ?? null)
        ? default_leave_policy(array_merge($curMeta['leavePolicy'], $input['leavePolicy']))
        : $curMeta['leavePolicy'];
    $leavePolicy['policyNotes'] = sanitize_plain_text($leavePolicy['policyNotes'] ?? '', 400);
    $branchesJson = encode_tenant_branches_meta($branches, $leavePolicy, $curMeta['billingHold'], $curMeta['nazimIssuedPassword'], $curMeta['featureOverrides'], $curMeta['disabledDeviceIds']);
    $geo       = array_merge($cur['geofence'], is_array($input['geofence'] ?? null) ? $input['geofence'] : []);
    $geo['label'] = sanitize_plain_text($geo['label'] ?? 'Main Campus', 160);
    $rules     = array_merge($cur['payrollRules'], is_array($input['payrollRules'] ?? null) ? $input['payrollRules'] : []);
    $wa        = isset($input['whatsappEnabled']) ? (bool)$input['whatsappEnabled'] : $cur['whatsappEnabled'];

    if ($pdo) {
        pdo_update_filtered($pdo, 'tenants', [
            'institution_name' => $instName,
            'institution_address' => $instAddr,
            'institution_phone' => $instPhone,
            'institution_email' => $instEmail,
            'branches_json' => $branchesJson,
            'branches' => json_encode(array_values($branches), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE),
            'geofence_enabled' => !empty($geo['enabled']) ? 1 : 0,
            'geofence_lat' => (float)$geo['latitude'],
            'geofence_lng' => (float)$geo['longitude'],
            'geofence_radius_m' => (int)$geo['radiusMeters'],
            'geofence_label' => (string)($geo['label'] ?? 'Main Campus'),
            'pf_enabled' => !empty($rules['pfEnabled']) ? 1 : 0,
            'pf_percent' => (float)$rules['pfEmployeePercent'],
            'esic_enabled' => !empty($rules['esicEnabled']) ? 1 : 0,
            'esic_percent' => (float)$rules['esicPercent'],
            'esic_ceiling' => (int)$rules['esicWageCeiling'],
            'pt_enabled' => !empty($rules['professionalTaxEnabled']) ? 1 : 0,
            'pt_amount' => (int)$rules['professionalTaxAmount'],
            'tds_enabled' => !empty($rules['tdsEnabled']) ? 1 : 0,
            'tds_percent' => (float)$rules['tdsPercent'],
            'late_grace_minutes' => (int)($rules['lateGraceMinutes'] ?? 10),
            'late_fine_per_min' => (float)$rules['lateFinePerMinute'],
            'overtime_multiplier' => (float)$rules['overtimeRateMultiplier'],
            'working_days_month' => (int)$rules['workingDaysPerMonth'],
            'whatsapp_enabled' => $wa ? 1 : 0,
        ], ['id' => $activeTenantId]);
        save_tenant_meta_entry($activeTenantId, $branches, $leavePolicy, $curMeta['billingHold'], $curMeta['nazimIssuedPassword'], $curMeta['featureOverrides'], $curMeta['disabledDeviceIds']);
    } else {
        $store = load_json_store();
        foreach ($store['tenants'] as &$t) {
            if (($t['id'] ?? '') === $activeTenantId) {
                $t['institution_name'] = $instName;
                $t['institution_address'] = $instAddr;
                $t['institution_phone'] = $instPhone;
                $t['institution_email'] = $instEmail;
                $t['branches'] = $branches;
                $t['leave_policy'] = $leavePolicy;
                $t['geofence_enabled'] = !empty($geo['enabled']) ? 1 : 0;
                $t['geofence_lat'] = (float)$geo['latitude'];
                $t['geofence_lng'] = (float)$geo['longitude'];
                $t['geofence_radius_m'] = (int)$geo['radiusMeters'];
                $t['geofence_label'] = (string)($geo['label'] ?? 'Main Campus');
                $t['pf_enabled'] = !empty($rules['pfEnabled']);
                $t['pf_percent'] = (float)$rules['pfEmployeePercent'];
                $t['esic_enabled'] = !empty($rules['esicEnabled']);
                $t['esic_percent'] = (float)$rules['esicPercent'];
                $t['esic_ceiling'] = (int)$rules['esicWageCeiling'];
                $t['pt_enabled'] = !empty($rules['professionalTaxEnabled']);
                $t['pt_amount'] = (int)$rules['professionalTaxAmount'];
                $t['tds_enabled'] = !empty($rules['tdsEnabled']);
                $t['tds_percent'] = (float)$rules['tdsPercent'];
                $t['late_grace_minutes'] = (int)($rules['lateGraceMinutes'] ?? 10);
                $t['late_fine_per_min'] = (float)$rules['lateFinePerMinute'];
                $t['overtime_multiplier'] = (float)$rules['overtimeRateMultiplier'];
                $t['working_days_month'] = (int)$rules['workingDaysPerMonth'];
                $t['whatsapp_enabled'] = $wa;
                if ($activeTenantId === 'tenant-1') $store['tenant'] = $t;
                break;
            }
        }
        unset($t);
        save_json_store($store);
    }

    write_audit_log($user['username'], $user['role'], 'INSTITUTION_RULES_UPDATED', 'Settings', 'Updated institution profile, leave policy, statutory payroll percentages, or GPS geofence rules.', 'Info');
    json_response(['tenant' => get_tenant_array($pdo, $activeTenantId)]);
}

// =========================================================================
// STAFF PORTAL ACCOUNTS: POST /api/staff-accounts & PUT /api/staff-accounts/:id
// =========================================================================
if ($route === 'staff-accounts' && $method === 'POST') {
    require_authority($user);
    if ($user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
        json_response(['error' => 'Only Nazim or Supreme Admin can create staff portal accounts.'], 403);
    }
    $uname = sanitize_plain_text($input['username'] ?? '', 80);
    $pass  = trim((string)($input['password'] ?? ''));
    $dname = sanitize_plain_text($input['displayName'] ?? $uname, 140) ?: $uname;
    $role  = ($input['role'] ?? '') === 'manager' ? 'manager' : 'admin';
    $branch = sanitize_plain_text($input['branch'] ?? 'Main Campus', 100) ?: 'Main Campus';
    if ($uname === '') {
        json_response(['error' => 'Username is required.'], 400);
    }
    $pwErr = strong_password_error($pass);
    if ($pwErr !== null) {
        json_response(['error' => $pwErr], 400);
    }
    $newId = 'usr-' . bin2hex(random_bytes(3));
    $hash  = password_hash($pass, PASSWORD_BCRYPT);

    if ($pdo) {
        $chk = $pdo->prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1');
        $chk->execute([$uname]);
        if ($chk->fetch()) json_response(['error' => 'Username already exists.'], 409);
        pdo_insert_filtered($pdo, 'users', [
            'id' => $newId,
            'tenant_id' => $activeTenantId,
            'username' => $uname,
            'display_name' => $dname,
            'role' => $role,
            'password_hash' => $hash,
            'branch' => $branch,
            'active' => 1,
        ]);
    } else {
        $store = load_json_store();
        foreach ($store['users'] as $u) {
            if (strcasecmp($u['username'], $uname) === 0) json_response(['error' => 'Username already exists.'], 409);
        }
        $store['users'][] = ['id' => $newId, 'tenant_id' => $activeTenantId, 'username' => $uname, 'display_name' => $dname, 'role' => $role, 'password_hash' => $hash, 'branch' => $branch, 'active' => 1];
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
    $newPassRaw = array_key_exists('newPassword', $input) ? trim((string)$input['newPassword']) : '';
    if ($newPassRaw !== '') {
        $pwErr = strong_password_error($newPassRaw);
        if ($pwErr !== null) json_response(['error' => $pwErr], 400);
    }

    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM users WHERE id = ? AND tenant_id = ? LIMIT 1');
        $st->execute([$targetId, $activeTenantId]);
        $target = $st->fetch();
        if (!$target || $target['role'] === 'vendor') json_response(['error' => 'Account not found.'], 404);

        $dname  = !empty($input['displayName']) && trim((string)$input['displayName']) !== '' ? sanitize_plain_text($input['displayName'], 140) : $target['display_name'];
        $branch = !empty($input['branch']) && trim((string)$input['branch']) !== '' ? sanitize_plain_text($input['branch'], 100) : $target['branch'];
        $role   = ($target['role'] !== 'super_admin' && in_array($input['role'] ?? '', ['admin', 'manager'], true)) ? $input['role'] : $target['role'];
        $active = isset($input['active']) ? (!empty($input['active']) ? 1 : 0) : (int)$target['active'];

        $updatePayload = [
            'display_name' => $dname,
            'branch' => $branch,
            'role' => $role,
            'active' => $active,
        ];
        if ($newPassRaw !== '') {
            $updatePayload['password_hash'] = password_hash($newPassRaw, PASSWORD_BCRYPT);
        }
        pdo_update_filtered($pdo, 'users', $updatePayload, ['id' => $targetId]);
        if ($active === 0 || $newPassRaw !== '') {
            revoke_user_sessions($pdo, (string)$targetId);
        }
        $uname = $target['username'];
    } else {
        $store = load_json_store();
        $uname = '';
        $shouldRevoke = false;
        foreach ($store['users'] as &$u) {
            if ($u['id'] === $targetId && ($u['tenant_id'] ?? $u['tenantId'] ?? 'tenant-1') === $activeTenantId && $u['role'] !== 'vendor') {
                if (isset($input['active'])) {
                    $u['active'] = !empty($input['active']) ? 1 : 0;
                    if ($u['active'] === 0) $shouldRevoke = true;
                }
                if (!empty($input['displayName'])) $u['display_name'] = sanitize_plain_text($input['displayName'], 140);
                if (!empty($input['branch'])) $u['branch'] = sanitize_plain_text($input['branch'], 100);
                if ($u['role'] !== 'super_admin' && in_array($input['role'] ?? '', ['admin', 'manager'], true)) $u['role'] = $input['role'];
                if ($newPassRaw !== '') {
                    $u['password_hash'] = password_hash($newPassRaw, PASSWORD_BCRYPT);
                    $shouldRevoke = true;
                }
                $uname = $u['username'];
                break;
            }
        }
        unset($u);
        if ($uname === '') json_response(['error' => 'Account not found.'], 404);
        save_json_store($store);
        if ($shouldRevoke) revoke_user_sessions(null, (string)$targetId);
    }
    write_audit_log($user['username'], $user['role'], 'STAFF_ACCOUNT_UPDATED', 'Settings', "Updated account \"{$uname}\"", 'Info');
    json_response(['ok' => true]);
}

if (
    (preg_match('#^staff-accounts/([^/]+)$#', $route, $m) && $method === 'DELETE') ||
    (preg_match('#^staff-accounts/([^/]+)/delete$#', $route, $m) && $method === 'POST')
) {
    require_authority($user);
    if ($user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
        json_response(['error' => 'Forbidden.'], 403);
    }
    $targetId = $m[1];
    if ($targetId === (string)($user['id'] ?? '')) {
        json_response(['error' => 'You cannot delete your own currently logged-in account.'], 400);
    }
    $deletedUsername = '';
    if ($pdo) {
        $st = $pdo->prepare('SELECT id, username, role FROM users WHERE id = ? AND tenant_id = ? LIMIT 1');
        $st->execute([$targetId, $activeTenantId]);
        $target = $st->fetch();
        if (!$target) json_response(['error' => 'Account not found.'], 404);
        if (($target['role'] ?? '') === 'vendor') {
            json_response(['error' => 'Supreme Vendor account cannot be deleted.'], 403);
        }
        $deletedUsername = (string)$target['username'];
        $pdo->prepare('DELETE FROM users WHERE id = ? AND tenant_id = ?')->execute([$targetId, $activeTenantId]);
        revoke_user_sessions($pdo, (string)$targetId);
    } else {
        $store = load_json_store();
        $foundIdx = -1;
        foreach ($store['users'] as $idx => $u) {
            if (($u['id'] ?? '') === $targetId && ($u['tenant_id'] ?? $u['tenantId'] ?? 'tenant-1') === $activeTenantId) {
                $foundIdx = $idx;
                break;
            }
        }
        if ($foundIdx < 0) json_response(['error' => 'Account not found.'], 404);
        if (($store['users'][$foundIdx]['role'] ?? '') === 'vendor') {
            json_response(['error' => 'Supreme Vendor account cannot be deleted.'], 403);
        }
        $deletedUsername = (string)($store['users'][$foundIdx]['username'] ?? $targetId);
        array_splice($store['users'], $foundIdx, 1);
        save_json_store($store);
        revoke_user_sessions(null, (string)$targetId);
    }
    write_audit_log($user['username'], $user['role'], 'STAFF_ACCOUNT_DELETED', 'Settings', "Permanently deleted portal account \"{$deletedUsername}\"", 'Critical');
    json_response(['ok' => true]);
}

// =========================================================================
// EMPLOYEES CRUD & TALEEMPRO CSV IMPORT
// =========================================================================
if ($route === 'employees' && $method === 'POST') {
    require_operational_authority($user);
    $empCode = strtoupper(sanitize_plain_text($input['employeeId'] ?? '', 40));
    $name    = sanitize_plain_text($input['name'] ?? '', 140);
    if ($empCode === '' || $name === '') {
        json_response(['error' => 'Employee ID and Name are required.'], 400);
    }
    $id       = 'emp-' . bin2hex(random_bytes(3));
    $guardian = sanitize_plain_text($input['guardianName'] ?? '', 140);
    $gender   = in_array($input['gender'] ?? '', ['Male', 'Female', 'Other'], true) ? $input['gender'] : 'Male';
    $phone    = sanitize_plain_text($input['phone'] ?? '', 30);
    $email    = sanitize_plain_text($input['email'] ?? '', 120);
    $dept     = sanitize_plain_text($input['department'] ?? 'General', 100) ?: 'General';
    $desig    = sanitize_plain_text($input['designation'] ?? 'Staff', 100) ?: 'Staff';
    $branch   = sanitize_plain_text($input['branch'] ?? 'Main Campus', 100) ?: 'Main Campus';
    $shiftId  = trim((string)($input['shiftId'] ?? 'shift-morning')) ?: 'shift-morning';
    $salary   = (float)($input['monthlySalary'] ?? 20000);
    $bioId    = trim((string)($input['biometricId'] ?? ''));
    $bank     = trim((string)($input['bankName'] ?? ''));
    $accNo    = trim((string)($input['accountNo'] ?? ''));
    $ifsc     = strtoupper(trim((string)($input['ifsc'] ?? '')));
    $pan      = strtoupper(trim((string)($input['pan'] ?? '')));
    $uan      = trim((string)($input['uan'] ?? ''));
    $ay       = trim((string)($input['academicYear'] ?? '2026-2027')) ?: '2026-2027';
    $status   = ($input['status'] ?? 'Active') === 'Inactive' ? 'Inactive' : 'Active';
    $joined   = trim((string)($input['joinedDate'] ?? ist_today())) ?: ist_today();
    $phoneDigits = (string)preg_replace('/\D+/', '', $phone);
    $pin      = trim((string)($input['portalPin'] ?? ($phoneDigits !== '' ? substr($phoneDigits, -4) : '1234')));
    $pinHash  = password_hash($pin, PASSWORD_BCRYPT);

    if ($pdo) {
        $chk = $pdo->prepare('SELECT id FROM employees WHERE tenant_id = ? AND UPPER(employee_id) = ? LIMIT 1');
        $chk->execute([$activeTenantId, $empCode]);
        if ($chk->fetch()) json_response(['error' => 'Employee ID already exists.'], 409);

        try {
            $pdo->prepare('INSERT INTO employees (id, tenant_id, employee_id, name, guardian_name, gender, phone, email, department, designation, branch, shift_id, monthly_salary, biometric_id, bank_name, account_no, ifsc, pan, uan, academic_year, portal_pin_hash, status, joined_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$id, $activeTenantId, $empCode, $name, $guardian, $gender, $phone, $email, $dept, $desig, $branch, $shiftId, $salary, $bioId, $bank, $accNo, $ifsc, $pan, $uan, $ay, $pinHash, $status, $joined]);
        } catch (Throwable $e) {
            json_response(['error' => 'Employee ID must be unique in database (' . $e->getMessage() . ').'], 409);
        }
    } else {
        $store = load_json_store();
        foreach ($store['employees'] as $e) {
            if (($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId && strtoupper($e['employee_id'] ?? $e['employeeId'] ?? '') === $empCode) {
                json_response(['error' => 'Employee ID already exists.'], 409);
            }
        }
        $store['employees'][] = [
            'id' => $id, 'tenant_id' => $activeTenantId, 'employee_id' => $empCode, 'name' => $name, 'guardian_name' => $guardian, 'gender' => $gender,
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
    require_operational_authority($user);
    $empUid = $m[1];
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM employees WHERE id = ? AND tenant_id = ? LIMIT 1');
        $st->execute([$empUid, $activeTenantId]);
        $cur = $st->fetch();
        if (!$cur) json_response(['error' => 'Employee not found.'], 404);

        $gender = in_array($input['gender'] ?? '', ['Male', 'Female', 'Other'], true) ? $input['gender'] : $cur['gender'];
        $status = ($input['status'] ?? $cur['status']) === 'Inactive' ? 'Inactive' : 'Active';
        $pinHash = !empty($input['portalPin']) && trim((string)$input['portalPin']) !== ''
            ? password_hash(trim((string)$input['portalPin']), PASSWORD_BCRYPT)
            : $cur['portal_pin_hash'];

        $pdo->prepare('UPDATE employees SET name = ?, guardian_name = ?, gender = ?, phone = ?, email = ?, department = ?, designation = ?, branch = ?, shift_id = ?, monthly_salary = ?, biometric_id = ?, bank_name = ?, account_no = ?, ifsc = ?, pan = ?, uan = ?, academic_year = ?, portal_pin_hash = ?, status = ? WHERE id = ? AND tenant_id = ?')
            ->execute([
                sanitize_plain_text($input['name'] ?? $cur['name'], 140),
                sanitize_plain_text($input['guardianName'] ?? $cur['guardian_name'], 140),
                $gender,
                sanitize_plain_text($input['phone'] ?? $cur['phone'], 30),
                sanitize_plain_text($input['email'] ?? $cur['email'], 120),
                sanitize_plain_text($input['department'] ?? $cur['department'], 100),
                sanitize_plain_text($input['designation'] ?? $cur['designation'], 100),
                sanitize_plain_text($input['branch'] ?? $cur['branch'], 100),
                $input['shiftId'] ?? $cur['shift_id'],
                (float)($input['monthlySalary'] ?? $cur['monthly_salary']),
                sanitize_plain_text($input['biometricId'] ?? $cur['biometric_id'], 60),
                sanitize_plain_text($input['bankName'] ?? $cur['bank_name'], 100),
                sanitize_plain_text($input['accountNo'] ?? $cur['account_no'], 60),
                strtoupper(sanitize_plain_text($input['ifsc'] ?? $cur['ifsc'], 20)),
                strtoupper(sanitize_plain_text($input['pan'] ?? $cur['pan'], 20)),
                sanitize_plain_text($input['uan'] ?? $cur['uan'], 30),
                sanitize_plain_text($input['academicYear'] ?? $cur['academic_year'], 20),
                $pinHash, $status, $empUid, $activeTenantId,
            ]);
        $st->execute([$empUid, $activeTenantId]);
        $updatedRow = $st->fetch();
        write_audit_log($user['username'], $user['role'], 'EMPLOYEE_UPDATED', 'Employees', "Updated employee {$cur['employee_id']}", 'Info');
        json_response(map_employee_row($updatedRow));
    }

    $store = load_json_store();
    $updated = null;
    foreach ($store['employees'] as &$e) {
        if ($e['id'] === $empUid && ($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId) {
            foreach (['name' => 'name', 'guardianName' => 'guardian_name', 'gender' => 'gender', 'phone' => 'phone', 'email' => 'email', 'department' => 'department', 'designation' => 'designation', 'branch' => 'branch', 'shiftId' => 'shift_id', 'biometricId' => 'biometric_id', 'bankName' => 'bank_name', 'accountNo' => 'account_no', 'uan' => 'uan', 'academicYear' => 'academic_year', 'status' => 'status'] as $inK => $dbK) {
                if (isset($input[$inK])) $e[$dbK] = $input[$inK];
            }
            if (isset($input['monthlySalary'])) $e['monthly_salary'] = (float)$input['monthlySalary'];
            if (isset($input['ifsc'])) $e['ifsc'] = strtoupper((string)$input['ifsc']);
            if (isset($input['pan'])) $e['pan'] = strtoupper((string)$input['pan']);
            if (!empty($input['portalPin'])) $e['portal_pin_hash'] = password_hash(trim((string)$input['portalPin']), PASSWORD_BCRYPT);
            $updated = map_employee_row($e);
            break;
        }
    }
    unset($e);
    if (!$updated) json_response(['error' => 'Employee not found.'], 404);
    save_json_store($store);
    json_response($updated);
}

if (preg_match('#^employees/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    require_operational_authority($user);
    $empUid = $m[1];
    if ($pdo) {
        $st = $pdo->prepare('SELECT employee_id, name FROM employees WHERE id = ? AND tenant_id = ? LIMIT 1');
        $st->execute([$empUid, $activeTenantId]);
        $emp = $st->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);
        $pdo->prepare('DELETE FROM employees WHERE id = ? AND tenant_id = ?')->execute([$empUid, $activeTenantId]);
        write_audit_log($user['username'], $user['role'], 'EMPLOYEE_DELETED', 'Employees', "Removed employee {$emp['employee_id']} ({$emp['name']})", 'Warning');
        json_response(['ok' => true]);
    }
    $store = load_json_store();
    $store['employees'] = array_values(array_filter($store['employees'], static fn($e) => !($e['id'] === $empUid && ($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId)));
    save_json_store($store);
    json_response(['ok' => true]);
}

if ($route === 'employees/import-csv' && $method === 'POST') {
    require_operational_authority($user);
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    if (empty($caps['taleemProCsv'])) {
        json_response(['error' => 'TaleemPro CSV Import requires Standard Plan or Custom Add-On.'], 403);
    }
    $csvText = preg_replace('/^\xEF\xBB\xBF/', '', (string)($input['csvText'] ?? ''));
    $lines   = array_values(array_filter(array_map('trim', preg_split('/\r?\n/', (string)$csvText))));
    if (count($lines) < 2) {
        json_response(['error' => 'CSV must include header row and at least one data row.'], 400);
    }

    $imported = 0;
    $updated  = 0;
    if ($pdo) {
        $shStmt = $pdo->prepare('SELECT id, name, code FROM shifts WHERE tenant_id = ?');
        $shStmt->execute([$activeTenantId]);
        $shifts = $shStmt->fetchAll();

        $chkStmt = $pdo->prepare('SELECT id FROM employees WHERE tenant_id = ? AND UPPER(employee_id) = ? LIMIT 1');
        $insStmt = $pdo->prepare('INSERT INTO employees (id, tenant_id, employee_id, name, guardian_name, gender, phone, email, department, designation, branch, shift_id, monthly_salary, biometric_id, bank_name, account_no, ifsc, pan, uan, academic_year, portal_pin_hash, status, joined_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Active", ?)');
        $updStmt = $pdo->prepare('UPDATE employees SET name = ?, guardian_name = ?, gender = ?, phone = ?, email = ?, department = ?, designation = ?, shift_id = ?, monthly_salary = ?, biometric_id = ?, bank_name = ?, account_no = ?, ifsc = ?, pan = ?, uan = ?, academic_year = ? WHERE tenant_id = ? AND UPPER(employee_id) = ?');

        $todayIst = ist_today();
        for ($i = 1; $i < count($lines); $i++) {
            $cols = array_map(static fn($c) => unsanitize_csv_val((string)$c), str_getcsv($lines[$i]));
            if (count($cols) < 7 || trim($cols[0] ?? '') === '' || trim($cols[1] ?? '') === '') continue;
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
            $phoneDigits = (string)preg_replace('/\D+/', '', $phone);
            $chkStmt->execute([$activeTenantId, $empCode]);
            if ($chkStmt->fetch()) {
                $updStmt->execute([
                    trim($cols[1]), trim($cols[2] ?? ''), $gender, $phone, trim($cols[5] ?? ''),
                    trim($cols[6] ?? 'General') ?: 'General', trim($cols[7] ?? 'Faculty') ?: 'Faculty', $shiftId,
                    (float)($cols[9] ?? 25000), trim($cols[10] ?? ''), trim($cols[11] ?? ''),
                    trim($cols[12] ?? ''), strtoupper(trim($cols[13] ?? '')), strtoupper(trim($cols[14] ?? '')),
                    trim($cols[15] ?? ''), trim($cols[16] ?? '2026-2027') ?: '2026-2027', $activeTenantId, $empCode,
                ]);
                $updated++;
            } else {
                $pinHash = password_hash($phoneDigits !== '' ? substr($phoneDigits, -4) : '1234', PASSWORD_BCRYPT);
                $insStmt->execute([
                    'emp-' . bin2hex(random_bytes(3)), $activeTenantId, $empCode, trim($cols[1]), trim($cols[2] ?? ''), $gender, $phone,
                    trim($cols[5] ?? ''), trim($cols[6] ?? 'General') ?: 'General', trim($cols[7] ?? 'Faculty') ?: 'Faculty',
                    $tenant['branches'][0] ?? 'Main Campus', $shiftId, (float)($cols[9] ?? 25000),
                    trim($cols[10] ?? ''), trim($cols[11] ?? ''), trim($cols[12] ?? ''),
                    strtoupper(trim($cols[13] ?? '')), strtoupper(trim($cols[14] ?? '')),
                    trim($cols[15] ?? ''), trim($cols[16] ?? '2026-2027') ?: '2026-2027', $pinHash, $todayIst,
                ]);
                $imported++;
            }
        }
        $eList = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ? ORDER BY employee_id ASC');
        $eList->execute([$activeTenantId]);
        $allEmps = array_map('map_employee_row', $eList->fetchAll());
    } else {
        $store = load_json_store();
        $tShifts = array_values(array_filter($store['shifts'], static fn($s) => ($s['tenant_id'] ?? $s['tenantId'] ?? 'tenant-1') === $activeTenantId));
        for ($i = 1; $i < count($lines); $i++) {
            $cols = array_map(static fn($c) => unsanitize_csv_val((string)$c), str_getcsv($lines[$i]));
            if (count($cols) < 7 || empty($cols[0]) || empty($cols[1])) continue;
            $empCode = strtoupper(trim($cols[0]));
            $shiftId = $tShifts[0]['id'] ?? 'shift-morning';
            $gender  = ($cols[3] ?? '') === 'Female' ? 'Female' : (($cols[3] ?? '') === 'Other' ? 'Other' : 'Male');
            $phone   = trim($cols[4] ?? '');
            $foundIdx = -1;
            foreach ($store['employees'] as $idx => $ex) {
                if (($ex['tenant_id'] ?? $ex['tenantId'] ?? 'tenant-1') === $activeTenantId && strtoupper($ex['employee_id'] ?? $ex['employeeId'] ?? '') === $empCode) {
                    $foundIdx = $idx;
                    break;
                }
            }
            $rec = [
                'id' => $foundIdx >= 0 ? $store['employees'][$foundIdx]['id'] : ('emp-' . bin2hex(random_bytes(3))),
                'tenant_id' => $activeTenantId,
                'employee_id' => $empCode,
                'name' => trim($cols[1]),
                'guardian_name' => trim($cols[2] ?? ''),
                'gender' => $gender,
                'phone' => $phone,
                'email' => trim($cols[5] ?? ''),
                'department' => trim($cols[6] ?? 'General'),
                'designation' => trim($cols[7] ?? 'Faculty'),
                'branch' => $tenant['branches'][0] ?? 'Main Campus',
                'shift_id' => $shiftId,
                'monthly_salary' => (float)($cols[9] ?? 25000),
                'biometric_id' => trim($cols[10] ?? ''),
                'bank_name' => trim($cols[11] ?? ''),
                'account_no' => trim($cols[12] ?? ''),
                'ifsc' => strtoupper(trim($cols[13] ?? '')),
                'pan' => strtoupper(trim($cols[14] ?? '')),
                'uan' => trim($cols[15] ?? ''),
                'academic_year' => trim($cols[16] ?? '2026-2027'),
                'status' => 'Active',
                'joined_date' => gmdate('Y-m-d'),
            ];
            if ($foundIdx >= 0) {
                $store['employees'][$foundIdx] = array_merge($store['employees'][$foundIdx], $rec);
                $updated++;
            } else {
                $rec['portal_pin_hash'] = password_hash(substr($phone !== '' ? $phone : '1234', -4), PASSWORD_BCRYPT);
                $store['employees'][] = $rec;
                $imported++;
            }
        }
        save_json_store($store);
        $allEmps = array_map('map_employee_row', array_values(array_filter($store['employees'], static fn($e) => ($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId)));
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
    $tenantForShift = get_tenant_array($pdo, $activeTenantId);
    $id     = 'shift-' . bin2hex(random_bytes(3));
    $code   = trim((string)($input['code'] ?? (strtoupper(substr($name, 0, 3)) . '-01')));
    $grace  = (int)($input['graceMinutes'] ?? ($tenantForShift['payrollRules']['lateGraceMinutes'] ?? 10));
    $break  = (int)($input['breakMinutes'] ?? 30);
    $half   = (float)($input['halfDayHours'] ?? 4);
    $full   = (float)($input['fullDayHours'] ?? 8);
    $branch = trim((string)($input['branch'] ?? ($tenantForShift['branches'][0] ?? 'Main Campus'))) ?: 'Main Campus';

    if ($pdo) {
        pdo_insert_filtered($pdo, 'shifts', [
            'id' => $id,
            'tenant_id' => $activeTenantId,
            'name' => $name,
            'code' => $code,
            'start_time' => $start,
            'end_time' => $end,
            'grace_minutes' => $grace,
            'break_minutes' => $break,
            'half_day_hours' => $half,
            'full_day_hours' => $full,
            'branch' => $branch,
        ]);
    } else {
        $store = load_json_store();
        $store['shifts'][] = ['id' => $id, 'tenant_id' => $activeTenantId, 'name' => $name, 'code' => $code, 'start_time' => $start, 'end_time' => $end, 'grace_minutes' => $grace, 'break_minutes' => $break, 'half_day_hours' => $half, 'full_day_hours' => $full, 'branch' => $branch];
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'SHIFT_CREATED', 'Shifts', "Created shift {$name} ({$start}-{$end})", 'Info');
    json_response(['id' => $id, 'name' => $name, 'code' => $code, 'startTime' => $start, 'endTime' => $end, 'graceMinutes' => $grace, 'breakMinutes' => $break, 'halfDayHours' => $half, 'fullDayHours' => $full, 'branch' => $branch]);
}

if (preg_match('#^shifts/([^/]+)$#', $route, $m) && $method === 'PUT') {
    require_authority($user);
    $shiftId = $m[1];
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM shifts WHERE id = ? AND tenant_id = ? LIMIT 1');
        $st->execute([$shiftId, $activeTenantId]);
        $cur = $st->fetch();
        if (!$cur) json_response(['error' => 'Shift not found.'], 404);
        pdo_update_filtered($pdo, 'shifts', [
            'name' => $input['name'] ?? $cur['name'],
            'code' => $input['code'] ?? $cur['code'],
            'start_time' => $input['startTime'] ?? $cur['start_time'],
            'end_time' => $input['endTime'] ?? $cur['end_time'],
            'grace_minutes' => (int)($input['graceMinutes'] ?? $cur['grace_minutes']),
            'break_minutes' => (int)($input['breakMinutes'] ?? $cur['break_minutes']),
            'half_day_hours' => (float)($input['halfDayHours'] ?? $cur['half_day_hours']),
            'full_day_hours' => (float)($input['fullDayHours'] ?? $cur['full_day_hours']),
            'branch' => $input['branch'] ?? $cur['branch'],
        ], ['id' => $shiftId, 'tenant_id' => $activeTenantId]);
        $st->execute([$shiftId, $activeTenantId]);
        write_audit_log($user['username'], $user['role'], 'SHIFT_UPDATED', 'Shifts', "Updated shift {$shiftId}", 'Info');
        json_response(map_shift_row($st->fetch()));
    }
    $store = load_json_store();
    $updated = null;
    foreach ($store['shifts'] as &$s) {
        if ($s['id'] === $shiftId && ($s['tenant_id'] ?? $s['tenantId'] ?? 'tenant-1') === $activeTenantId) {
            if (isset($input['name'])) $s['name'] = trim((string)$input['name']);
            if (isset($input['code'])) $s['code'] = trim((string)$input['code']);
            if (isset($input['startTime'])) $s['start_time'] = $input['startTime'];
            if (isset($input['endTime'])) $s['end_time'] = $input['endTime'];
            if (isset($input['graceMinutes'])) $s['grace_minutes'] = (int)$input['graceMinutes'];
            if (isset($input['breakMinutes'])) $s['break_minutes'] = (int)$input['breakMinutes'];
            if (isset($input['halfDayHours'])) $s['half_day_hours'] = (float)$input['halfDayHours'];
            if (isset($input['fullDayHours'])) $s['full_day_hours'] = (float)$input['fullDayHours'];
            if (isset($input['branch'])) $s['branch'] = $input['branch'];
            $updated = map_shift_row($s);
            break;
        }
    }
    unset($s);
    if (!$updated) json_response(['error' => 'Shift not found.'], 404);
    save_json_store($store);
    json_response($updated);
}

if (preg_match('#^shifts/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    require_authority($user);
    if ($pdo) {
        $pdo->prepare('DELETE FROM shifts WHERE id = ? AND tenant_id = ?')->execute([$m[1], $activeTenantId]);
    } else {
        $store = load_json_store();
        $store['shifts'] = array_values(array_filter($store['shifts'], static fn($s) => !($s['id'] === $m[1] && ($s['tenant_id'] ?? $s['tenantId'] ?? 'tenant-1') === $activeTenantId)));
        save_json_store($store);
    }
    json_response(['ok' => true]);
}

// =========================================================================
// ATTENDANCE (Manual, Audit Correction, GPS Geofenced Self Check-In)
// =========================================================================
if ($route === 'attendance/manual' && $method === 'POST') {
    require_operational_authority($user);
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $tenantGrace = (int)($tenant['payrollRules']['lateGraceMinutes'] ?? 10);
    $empId  = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $date   = trim((string)($input['date'] ?? ist_today()));
    $signIn = $input['signIn'] ?? null;
    $signOut = $input['signOut'] ?? null;
    $statusIn = $input['status'] ?? null;

    if ($pdo) {
        $empStmt = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ? AND UPPER(employee_id) = ? LIMIT 1');
        $empStmt->execute([$activeTenantId, $empId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);

        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
        $shStmt->execute([$emp['shift_id']]);
        $shift = $shStmt->fetch() ?: null;
        $breakMins = (int)($shift['break_minutes'] ?? 0);

        $isOff = ($statusIn === 'Absent' || $statusIn === 'On Leave');
        $metrics = compute_attendance_metrics($isOff ? null : $signIn, $isOff ? null : $signOut, $shift, $breakMins, $tenantGrace);
        $finalStatus = $statusIn ?: $metrics['status'];
        $finalIn  = $isOff ? null : $signIn;
        $finalOut = $isOff ? null : $signOut;
        $workM = $isOff ? 0 : $metrics['workingMinutes'];
        $lateM = $isOff ? 0 : $metrics['lateMinutes'];
        $otM   = $isOff ? 0 : $metrics['overtimeMinutes'];

        $exStmt = $pdo->prepare('SELECT id FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ? LIMIT 1');
        $exStmt->execute([$activeTenantId, $emp['employee_id'], $date]);
        $exId = $exStmt->fetchColumn();

        if ($exId) {
            $pdo->prepare('UPDATE attendance_logs SET shift_id = ?, sign_in = ?, sign_out = ?, break_minutes = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ?, source = "Manual" WHERE id = ?')
                ->execute([$emp['shift_id'], $finalIn, $finalOut, $breakMins, $workM, $lateM, $otM, $finalStatus, $exId]);
            $attId = $exId;
        } else {
            $attId = 'att-' . bin2hex(random_bytes(3));
            $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Manual")')
                ->execute([$attId, $activeTenantId, $emp['employee_id'], $date, $emp['shift_id'], $finalIn, $finalOut, $breakMins, $workM, $lateM, $otM, $finalStatus]);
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

    $store = load_json_store();
    $emp = null;
    foreach ($store['employees'] as $e) {
        if (($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId && strtoupper($e['employee_id'] ?? $e['employeeId'] ?? '') === $empId) {
            $emp = map_employee_row($e);
            break;
        }
    }
    if (!$emp) json_response(['error' => 'Employee not found.'], 404);
    $shift = null;
    foreach ($store['shifts'] as $s) {
        if ($s['id'] === $emp['shiftId']) { $shift = $s; break; }
    }
    $breakMins = (int)($shift['break_minutes'] ?? $shift['breakMinutes'] ?? 0);
    $isOff = ($statusIn === 'Absent' || $statusIn === 'On Leave');
    $metrics = compute_attendance_metrics($isOff ? null : $signIn, $isOff ? null : $signOut, $shift, $breakMins, $tenantGrace);
    $rec = [
        'id' => 'att-' . bin2hex(random_bytes(3)), 'tenant_id' => $activeTenantId,
        'employeeId' => $emp['employeeId'], 'employeeName' => $emp['name'],
        'biometricId' => $emp['biometricId'], 'branch' => $emp['branch'],
        'date' => $date, 'shiftId' => $emp['shiftId'],
        'signIn' => $isOff ? null : $signIn, 'signOut' => $isOff ? null : $signOut,
        'breakMinutes' => $breakMins,
        'workingMinutes' => $isOff ? 0 : $metrics['workingMinutes'],
        'lateMinutes' => $isOff ? 0 : $metrics['lateMinutes'],
        'overtimeMinutes' => $isOff ? 0 : $metrics['overtimeMinutes'],
        'status' => $statusIn ?: $metrics['status'], 'source' => 'Manual',
    ];
    array_unshift($store['attendance'], $rec);
    save_json_store($store);
    json_response($rec);
}

if ($route === 'attendance/correction' && $method === 'POST') {
    require_operational_authority($user);
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    if (empty($caps['attendanceCorrections'])) {
        json_response(['error' => 'Attendance corrections require Standard Plan or Custom Add-On.'], 403);
    }
    $attId  = (string)($input['attendanceId'] ?? '');
    $newIn  = $input['newSignIn'] ?? null;
    $newOut = $input['newSignOut'] ?? null;
    $reason = sanitize_plain_text($input['reason'] ?? '', 350);
    if ($attId === '' || strlen($reason) < 3) {
        json_response(['error' => 'Correction reason is required for audit compliance.'], 400);
    }
    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM attendance_logs WHERE id = ? AND tenant_id = ? LIMIT 1');
        $st->execute([$attId, $activeTenantId]);
        $att = $st->fetch();
        if (!$att) json_response(['error' => 'Attendance record not found.'], 404);

        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
        $shStmt->execute([$att['shift_id']]);
        $shift = $shStmt->fetch() ?: null;
        $tenantGrace = (int)($tenant['payrollRules']['lateGraceMinutes'] ?? 10);
        $metrics = compute_attendance_metrics($newIn, $newOut, $shift, (int)$att['break_minutes'], $tenantGrace);

        $corId = 'cor-' . bin2hex(random_bytes(3));
        $pdo->prepare('INSERT INTO attendance_corrections (id, attendance_id, employee_id, old_sign_in, old_sign_out, new_sign_in, new_sign_out, reason, corrected_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$corId, $att['id'], $att['employee_id'], $att['sign_in'], $att['sign_out'], $newIn, $newOut, $reason, $user['username']]);

        $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ? WHERE id = ?')
            ->execute([$newIn, $newOut, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $attId]);

        write_audit_log($user['username'], $user['role'], 'ATTENDANCE_CORRECTED', 'Attendance', "Corrected {$att['employee_id']} ({$att['attendance_date']}) | Reason: {$reason}", 'Warning');
        json_response(['ok' => true]);
    }
    $store = load_json_store();
    foreach ($store['attendance'] as &$att) {
        if ($att['id'] === $attId && ($att['tenant_id'] ?? $att['tenantId'] ?? 'tenant-1') === $activeTenantId) {
            $shift = null;
            foreach ($store['shifts'] as $s) {
                if ($s['id'] === ($att['shiftId'] ?? '')) { $shift = $s; break; }
            }
            $tenantGrace = (int)($tenant['payrollRules']['lateGraceMinutes'] ?? 10);
            $metrics = compute_attendance_metrics($newIn, $newOut, $shift, (int)($att['breakMinutes'] ?? 0), $tenantGrace);
            array_unshift($store['corrections'], [
                'id' => 'cor-' . bin2hex(random_bytes(3)), 'tenant_id' => $activeTenantId,
                'attendanceId' => $att['id'], 'employeeId' => $att['employeeId'],
                'employeeName' => $att['employeeName'] ?? $att['employeeId'], 'date' => $att['date'],
                'oldSignIn' => $att['signIn'] ?? null, 'oldSignOut' => $att['signOut'] ?? null,
                'newSignIn' => $newIn, 'newSignOut' => $newOut,
                'reason' => $reason, 'correctedBy' => $user['username'], 'correctedAt' => gmdate('c'),
            ]);
            $att['signIn'] = $newIn;
            $att['signOut'] = $newOut;
            $att['workingMinutes'] = $metrics['workingMinutes'];
            $att['lateMinutes'] = $metrics['lateMinutes'];
            $att['overtimeMinutes'] = $metrics['overtimeMinutes'];
            $att['status'] = $metrics['status'];
            save_json_store($store);
            json_response(['ok' => true]);
        }
    }
    json_response(['error' => 'Attendance record not found.'], 404);
}

if ($route === 'attendance/gps-checkin' && $method === 'POST') {
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    if (empty($caps['gpsGeofencedSelfCheckIn'])) {
        json_response(['error' => 'GPS Geofenced Self Check-In requires Premium Plan or Custom Add-On.'], 403);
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
        $empStmt = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ? AND employee_id = ? LIMIT 1');
        $empStmt->execute([$activeTenantId, $empId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee record not found.'], 404);

        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
        $shStmt->execute([$emp['shift_id']]);
        $shift = $shStmt->fetch() ?: null;

        $todayStr = ist_today();
        $nowHHMM  = ist_hhmm();
        $tenantGrace = (int)($tenant['payrollRules']['lateGraceMinutes'] ?? 10);

        $attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ? LIMIT 1');
        $attStmt->execute([$activeTenantId, $empId, $todayStr]);
        $att = $attStmt->fetch();

        if ($action === 'checkin') {
            if ($att && !empty($att['sign_in'])) json_response(['error' => 'You have already checked in today.'], 400);
            $metrics = compute_attendance_metrics($nowHHMM, null, $shift, 0, $tenantGrace);
            if ($att) {
                $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, break_minutes = 0, working_minutes = 0, late_minutes = ?, overtime_minutes = 0, status = ?, source = "GPS Mobile", gps_lat = ?, gps_lng = ? WHERE id = ?')
                    ->execute([$nowHHMM, $metrics['lateMinutes'], $metrics['status'], $lat ?? $geo['latitude'], $lng ?? $geo['longitude'], $att['id']]);
            } else {
                $attId = 'att-' . bin2hex(random_bytes(3));
                $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source, gps_lat, gps_lng) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?, "GPS Mobile", ?, ?)')
                    ->execute([$attId, $activeTenantId, $empId, $todayStr, $emp['shift_id'], $nowHHMM, $metrics['lateMinutes'], $metrics['status'], $lat ?? $geo['latitude'], $lng ?? $geo['longitude']]);
            }
        } elseif ($action === 'break_start') {
            if (!$att || empty($att['sign_in'])) json_response(['error' => 'Check in first before starting break.'], 400);
            if (!empty($att['break_active_since'])) json_response(['error' => 'Break timer is already active.'], 400);
            $pdo->prepare('UPDATE attendance_logs SET break_active_since = UTC_TIMESTAMP() WHERE id = ?')->execute([$att['id']]);
        } elseif ($action === 'break_end') {
            if (!$att || empty($att['break_active_since'])) json_response(['error' => 'No active break found.'], 400);
            $startedTs = strtotime((string)$att['break_active_since'] . ' UTC') ?: strtotime((string)$att['break_active_since']);
            $diffMins = max(1, (int)round((time() - $startedTs) / 60));
            $pdo->prepare('UPDATE attendance_logs SET break_minutes = break_minutes + ?, break_active_since = NULL WHERE id = ?')->execute([$diffMins, $att['id']]);
        } elseif ($action === 'checkout') {
            if (!$att || empty($att['sign_in'])) json_response(['error' => 'Check in first before checking out.'], 400);
            $brk = (int)$att['break_minutes'];
            if (!empty($att['break_active_since'])) {
                $startedTs = strtotime((string)$att['break_active_since'] . ' UTC') ?: strtotime((string)$att['break_active_since']);
                $brk += max(1, (int)round((time() - $startedTs) / 60));
            }
            $metrics = compute_attendance_metrics($att['sign_in'], $nowHHMM, $shift, $brk, $tenantGrace);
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
    require_operational_authority($user);
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    if (empty($caps['biometricIntegration'])) {
        json_response(['error' => 'Biometric Integration requires Advance Plan or Custom Add-On.'], 403);
    }
    $devName = sanitize_plain_text($input['deviceName'] ?? '', 120);
    $serial  = strtoupper(sanitize_plain_text($input['serialNumber'] ?? '', 80));
    if ($devName === '' || $serial === '') {
        json_response(['error' => 'Device name and serial number are required.'], 400);
    }
    $id       = 'dev-' . bin2hex(random_bytes(3));
    $brand    = sanitize_plain_text($input['brand'] ?? 'eSSL', 40) ?: 'eSSL';
    $model    = sanitize_plain_text($input['model'] ?? 'Cloud Terminal', 80) ?: 'Cloud Terminal';
    $branch   = sanitize_plain_text($input['branch'] ?? 'Main Campus', 100) ?: 'Main Campus';
    $location = sanitize_plain_text($input['location'] ?? 'Main Entrance', 140) ?: 'Main Entrance';
    $token    = 'te_bio_' . bin2hex(random_bytes(6));

    if ($pdo) {
        $pdo->prepare('INSERT INTO biometric_devices (id, tenant_id, device_name, serial_number, brand, model, branch, location, push_token, status, total_punches_synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, "Online", 0)')
            ->execute([$id, $activeTenantId, $devName, $serial, $brand, $model, $branch, $location, $token]);
    } else {
        $store = load_json_store();
        $store['devices'][] = [
            'id' => $id, 'tenant_id' => $activeTenantId, 'device_name' => $devName, 'serial_number' => $serial,
            'brand' => $brand, 'model' => $model, 'branch' => $branch, 'location' => $location,
            'push_token' => $token, 'last_sync_at' => null, 'status' => 'Online', 'total_punches_synced' => 0,
        ];
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'BIOMETRIC_DEVICE_ADDED', 'Biometric', "Registered {$brand} {$model} ({$serial}) at {$branch}", 'Info');
    json_response([
        'id' => $id, 'deviceName' => $devName, 'serialNumber' => $serial, 'brand' => $brand,
        'model' => $model, 'branch' => $branch, 'location' => $location, 'pushToken' => $token,
        'lastSyncAt' => null, 'status' => 'Online', 'totalPunchesSynced' => 0,
    ]);
}

if (preg_match('#^biometric/devices/([^/]+)$#', $route, $m) && $method === 'PUT') {
    require_operational_authority($user);
    $devId = $m[1];
    $curMeta = get_tenant_raw_meta($pdo, $activeTenantId);
    $disabledIds = $curMeta['disabledDeviceIds'];

    $normalizeDevStatus = static function ($rawStatus, string $fallback): string {
        if ($rawStatus === 'Disabled' || $rawStatus === 'Offline' || $rawStatus === 'Online') {
            return $rawStatus;
        }
        return ($fallback === 'Disabled' || $fallback === 'Offline') ? $fallback : 'Online';
    };

    if ($pdo) {
        $st = $pdo->prepare('SELECT * FROM biometric_devices WHERE id = ? AND tenant_id = ? LIMIT 1');
        $st->execute([$devId, $activeTenantId]);
        $cur = $st->fetch();
        if (!$cur) json_response(['error' => 'Biometric device not found.'], 404);

        $curEffStatus = in_array((string)$cur['id'], $disabledIds, true) ? 'Disabled' : (string)$cur['status'];
        $nextStatus = $normalizeDevStatus($input['status'] ?? $curEffStatus, $curEffStatus);

        if ($nextStatus === 'Disabled') {
            if (!in_array((string)$devId, $disabledIds, true)) $disabledIds[] = (string)$devId;
        } else {
            $disabledIds = array_values(array_filter($disabledIds, static fn($x) => $x !== (string)$devId));
        }

        $enumVals = get_column_enum_values($pdo, 'biometric_devices', 'status');
        $dbStatus = ($nextStatus === 'Disabled' && !in_array('Disabled', $enumVals, true)) ? 'Offline' : $nextStatus;

        $pdo->prepare('UPDATE biometric_devices SET device_name = ?, serial_number = ?, brand = ?, model = ?, branch = ?, location = ?, status = ? WHERE id = ? AND tenant_id = ?')
            ->execute([
                sanitize_plain_text($input['deviceName'] ?? $cur['device_name'], 120),
                strtoupper(sanitize_plain_text($input['serialNumber'] ?? $cur['serial_number'], 80)),
                sanitize_plain_text($input['brand'] ?? $cur['brand'], 40),
                sanitize_plain_text($input['model'] ?? $cur['model'], 80),
                sanitize_plain_text($input['branch'] ?? $cur['branch'], 100),
                sanitize_plain_text($input['location'] ?? $cur['location'], 140),
                $dbStatus, $devId, $activeTenantId,
            ]);

        $branchesJson = encode_tenant_branches_meta($curMeta['branches'], $curMeta['leavePolicy'], $curMeta['billingHold'], $curMeta['nazimIssuedPassword'], $curMeta['featureOverrides'], $disabledIds);
        pdo_update_filtered($pdo, 'tenants', ['branches_json' => $branchesJson], ['id' => $activeTenantId]);
        save_tenant_meta_entry($activeTenantId, $curMeta['branches'], $curMeta['leavePolicy'], $curMeta['billingHold'], $curMeta['nazimIssuedPassword'], $curMeta['featureOverrides'], $disabledIds);

        $st->execute([$devId, $activeTenantId]);
        write_audit_log($user['username'], $user['role'], 'BIOMETRIC_DEVICE_UPDATED', 'Biometric', "Updated biometric device {$devId} ({$nextStatus})", $nextStatus === 'Disabled' ? 'Warning' : 'Info');
        json_response(map_device_row($st->fetch(), $disabledIds));
    }
    $store = load_json_store();
    $updated = null;
    foreach ($store['devices'] as &$d) {
        if ($d['id'] === $devId && ($d['tenant_id'] ?? $d['tenantId'] ?? 'tenant-1') === $activeTenantId) {
            if (isset($input['deviceName'])) $d['device_name'] = sanitize_plain_text($input['deviceName'], 120);
            if (isset($input['serialNumber'])) $d['serial_number'] = strtoupper(sanitize_plain_text($input['serialNumber'], 80));
            if (isset($input['brand'])) $d['brand'] = sanitize_plain_text($input['brand'], 40);
            if (isset($input['model'])) $d['model'] = sanitize_plain_text($input['model'], 80);
            if (isset($input['branch'])) $d['branch'] = sanitize_plain_text($input['branch'], 100);
            if (isset($input['location'])) $d['location'] = sanitize_plain_text($input['location'], 140);
            if (isset($input['status'])) {
                $d['status'] = $normalizeDevStatus($input['status'], (string)($d['status'] ?? 'Online'));
                if ($d['status'] === 'Disabled') {
                    if (!in_array((string)$devId, $disabledIds, true)) $disabledIds[] = (string)$devId;
                } else {
                    $disabledIds = array_values(array_filter($disabledIds, static fn($x) => $x !== (string)$devId));
                }
                save_tenant_meta_entry($activeTenantId, $curMeta['branches'], $curMeta['leavePolicy'], $curMeta['billingHold'], $curMeta['nazimIssuedPassword'], $curMeta['featureOverrides'], $disabledIds);
            }
            $updated = map_device_row($d, $disabledIds);
            break;
        }
    }
    unset($d);
    if (!$updated) json_response(['error' => 'Biometric device not found.'], 404);
    save_json_store($store);
    json_response($updated);
}

if (preg_match('#^biometric/devices/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    require_operational_authority($user);
    $devId = $m[1];
    $curMeta = get_tenant_raw_meta($pdo, $activeTenantId);
    $disabledIds = array_values(array_filter($curMeta['disabledDeviceIds'], static fn($x) => $x !== (string)$devId));
    if (count($disabledIds) !== count($curMeta['disabledDeviceIds'])) {
        if ($pdo) {
            $branchesJson = encode_tenant_branches_meta($curMeta['branches'], $curMeta['leavePolicy'], $curMeta['billingHold'], $curMeta['nazimIssuedPassword'], $curMeta['featureOverrides'], $disabledIds);
            pdo_update_filtered($pdo, 'tenants', ['branches_json' => $branchesJson], ['id' => $activeTenantId]);
        }
        save_tenant_meta_entry($activeTenantId, $curMeta['branches'], $curMeta['leavePolicy'], $curMeta['billingHold'], $curMeta['nazimIssuedPassword'], $curMeta['featureOverrides'], $disabledIds);
    }
    if ($pdo) {
        $pdo->prepare('DELETE FROM biometric_devices WHERE id = ? AND tenant_id = ?')->execute([$devId, $activeTenantId]);
    } else {
        $store = load_json_store();
        $store['devices'] = array_values(array_filter($store['devices'], static fn($d) => !($d['id'] === $devId && ($d['tenant_id'] ?? $d['tenantId'] ?? 'tenant-1') === $activeTenantId)));
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'BIOMETRIC_DEVICE_DELETED', 'Biometric', "Deleted biometric device {$devId}", 'Warning');
    json_response(['ok' => true]);
}

if ($route === 'biometric/map-employee' && $method === 'POST') {
    require_operational_authority($user);
    $empId = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $bioId = sanitize_plain_text($input['biometricId'] ?? '', 60);
    if ($pdo) {
        $pdo->prepare('UPDATE employees SET biometric_id = ? WHERE tenant_id = ? AND UPPER(employee_id) = ?')->execute([$bioId, $activeTenantId, $empId]);
    } else {
        $store = load_json_store();
        foreach ($store['employees'] as &$e) {
            if (($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId && strtoupper($e['employee_id'] ?? $e['employeeId'] ?? '') === $empId) {
                $e['biometric_id'] = $bioId;
                break;
            }
        }
        unset($e);
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'BIOMETRIC_ID_MAPPED', 'Biometric', "Mapped {$empId} -> Biometric ID {$bioId}", 'Info');
    json_response(['ok' => true]);
}

if ($route === 'biometric/import' && $method === 'POST') {
    require_operational_authority($user);
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    if (empty($caps['biometricIntegration'])) {
        json_response(['error' => 'Biometric Integration requires Advance Plan or Custom Add-On.'], 403);
    }
    $rawLogText   = (string)($input['rawLogText'] ?? '');
    $deviceSerial = strtoupper(sanitize_plain_text($input['deviceSerial'] ?? 'USB-IMPORT', 80)) ?: 'USB-IMPORT';
    $punches = parse_universal_punch_lines($rawLogText);
    if (count($punches) === 0) {
        json_response(['error' => 'No valid punch timestamps found in uploaded log.'], 400);
    }

    $curMeta = get_tenant_raw_meta($pdo, $activeTenantId);
    $matchedRecords = 0;
    $unmatchedIds   = [];

    if ($pdo) {
        $dChk = $pdo->prepare('SELECT id, serial_number, status FROM biometric_devices WHERE tenant_id = ? AND UPPER(serial_number) = ? LIMIT 1');
        $dChk->execute([$activeTenantId, $deviceSerial]);
        $devRow = $dChk->fetch();
        if ($devRow) {
            $isDevDisabled = in_array((string)$devRow['status'], ['Disabled', 'Offline'], true)
                || in_array((string)$devRow['id'], $curMeta['disabledDeviceIds'], true);
            if ($isDevDisabled) {
                write_audit_log($user['username'], $user['role'], 'BIOMETRIC_USB_BLOCKED', 'Biometric', "Blocked USB log import for disabled device {$deviceSerial}", 'Warning');
                json_response([
                    'error' => "Biometric device {$deviceSerial} is currently disabled/offline. Enable the device before importing logs.",
                    'code' => 'DEVICE_DISABLED',
                ], 403);
            }
        }

        $empStmt = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ?');
        $empStmt->execute([$activeTenantId]);
        $emps = $empStmt->fetchAll();
        $empByBio = [];
        foreach ($emps as $e) {
            if (!empty($e['biometric_id'])) {
                $empByBio[ltrim((string)$e['biometric_id'], '0') ?: (string)$e['biometric_id']] = $e;
            }
        }
        $shifts = [];
        $shStmt = $pdo->prepare('SELECT * FROM shifts WHERE tenant_id = ?');
        $shStmt->execute([$activeTenantId]);
        foreach ($shStmt->fetchAll() as $sh) {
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
            $tenantGrace = (int)($tenant['payrollRules']['lateGraceMinutes'] ?? 10);
            $metrics = compute_attendance_metrics($signIn, $signOut, $shift, $brk, $tenantGrace);

            $exStmt = $pdo->prepare('SELECT id FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ? LIMIT 1');
            $exStmt->execute([$activeTenantId, $emp['employee_id'], $dateStr]);
            $exId = $exStmt->fetchColumn();

            if ($exId) {
                $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ?, break_minutes = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ?, source = "Biometric USB", device_serial = ? WHERE id = ?')
                    ->execute([$signIn, $signOut, $brk, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $deviceSerial, $exId]);
            } else {
                $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source, device_serial) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Biometric USB", ?)')
                    ->execute(['att-' . bin2hex(random_bytes(3)), $activeTenantId, $emp['employee_id'], $dateStr, $emp['shift_id'], $signIn, $signOut, $brk, $metrics['workingMinutes'], $metrics['lateMinutes'], $metrics['overtimeMinutes'], $metrics['status'], $deviceSerial]);
            }
            $matchedRecords++;
        }

        $pdo->prepare('UPDATE biometric_devices SET last_sync_at = UTC_TIMESTAMP(), total_punches_synced = total_punches_synced + ? WHERE tenant_id = ? AND UPPER(serial_number) = ?')
            ->execute([count($punches), $activeTenantId, $deviceSerial]);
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
    if (($user['portal'] ?? '') === 'user' && ($user['role'] ?? '') === 'super_admin') {
        json_response([
            'error' => 'Super Admin (Nazim) is restricted to organization governance & setup. Delegate daily operations to Admin or Manager accounts.',
            'code' => 'GOVERNANCE_ROLE_ONLY',
        ], 403);
    }
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    if (empty($caps['leaveManagement'])) {
        json_response(['error' => 'Leave Management requires Standard Plan or Custom Add-On.'], 403);
    }
    $targetEmpId = (($user['portal'] ?? '') === 'login') ? (string)$user['employeeId'] : strtoupper(trim((string)($input['employeeId'] ?? '')));
    $leaveType = in_array($input['leaveType'] ?? '', ['Casual', 'Sick', 'Earned', 'Unpaid'], true) ? $input['leaveType'] : 'Casual';
    $fromDate  = trim((string)($input['fromDate'] ?? ist_today()));
    $toDate    = trim((string)($input['toDate'] ?? $fromDate));
    if ($toDate < $fromDate) $toDate = $fromDate;
    $reason    = sanitize_plain_text($input['reason'] ?? '', 400);
    $days      = max(1, (int)round((strtotime($toDate) - strtotime($fromDate)) / 86400) + 1);
    $lvId      = 'lv-' . bin2hex(random_bytes(3));
    $initialStatus = (($user['portal'] ?? '') === 'user' && ($input['status'] ?? '') === 'Approved') ? 'Approved' : 'Pending';
    $revBy     = $initialStatus === 'Approved' ? $user['username'] : null;

    if ($pdo) {
        $empStmt = $pdo->prepare('SELECT employee_id, name, department, shift_id FROM employees WHERE tenant_id = ? AND UPPER(employee_id) = ? LIMIT 1');
        $empStmt->execute([$activeTenantId, $targetEmpId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);

        $pdo->prepare('INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type, from_date, to_date, days, reason, status, reviewed_by, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ' . ($revBy ? 'UTC_TIMESTAMP()' : 'NULL') . ')')
            ->execute([$lvId, $activeTenantId, $emp['employee_id'], $leaveType, $fromDate, $toDate, $days, $reason, $initialStatus, $revBy]);

        if ($initialStatus === 'Approved') {
            sync_approved_leave_to_attendance($pdo, $activeTenantId, $emp['employee_id'], $fromDate, $toDate, $emp['shift_id'] ?? null);
        }

        write_audit_log($user['username'], $user['role'], 'LEAVE_APPLIED', 'Leaves', "{$emp['name']} recorded for {$days} day(s) {$leaveType} leave ({$initialStatus})", 'Info');
        json_response([
            'id' => $lvId, 'employeeId' => $emp['employee_id'], 'employeeName' => $emp['name'],
            'department' => $emp['department'], 'leaveType' => $leaveType, 'fromDate' => $fromDate,
            'toDate' => $toDate, 'days' => $days, 'reason' => $reason, 'status' => $initialStatus,
            'reviewedBy' => $revBy, 'appliedAt' => gmdate('c'),
        ]);
    }
    $store = load_json_store();
    $emp = null;
    foreach ($store['employees'] as $e) {
        if (($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId && strtoupper($e['employee_id'] ?? $e['employeeId'] ?? '') === $targetEmpId) {
            $emp = map_employee_row($e);
            break;
        }
    }
    if (!$emp) json_response(['error' => 'Employee not found.'], 404);
    $rec = [
        'id' => $lvId, 'tenant_id' => $activeTenantId, 'employeeId' => $emp['employeeId'],
        'employeeName' => $emp['name'], 'department' => $emp['department'], 'leaveType' => $leaveType,
        'fromDate' => $fromDate, 'toDate' => $toDate, 'days' => $days, 'reason' => $reason,
        'status' => $initialStatus, 'reviewedBy' => $revBy, 'appliedAt' => gmdate('c'),
    ];
    array_unshift($store['leaves'], $rec);
    save_json_store($store);
    if ($initialStatus === 'Approved') {
        sync_approved_leave_to_attendance(null, $activeTenantId, $emp['employeeId'], $fromDate, $toDate, $emp['shiftId'] ?? null);
    }
    json_response($rec);
}

if (preg_match('#^leaves/([^/]+)$#', $route, $m) && $method === 'PUT') {
    require_operational_authority($user);
    $lvId   = $m[1];
    $status = ($input['status'] ?? '') === 'Rejected' ? 'Rejected' : 'Approved';
    if ($pdo) {
        $lvCur = $pdo->prepare('SELECT * FROM leave_requests WHERE id = ? AND tenant_id = ? LIMIT 1');
        $lvCur->execute([$lvId, $activeTenantId]);
        $lvRow = $lvCur->fetch();
        if (!$lvRow) json_response(['error' => 'Leave request not found.'], 404);
        $pdo->prepare('UPDATE leave_requests SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ? AND tenant_id = ?')
            ->execute([$status, $user['username'], $lvId, $activeTenantId]);
        if ($status === 'Approved') {
            $eSh = $pdo->prepare('SELECT shift_id FROM employees WHERE tenant_id = ? AND employee_id = ? LIMIT 1');
            $eSh->execute([$activeTenantId, $lvRow['employee_id']]);
            sync_approved_leave_to_attendance($pdo, $activeTenantId, (string)$lvRow['employee_id'], (string)$lvRow['from_date'], (string)$lvRow['to_date'], ($eSh->fetchColumn() ?: null));
        }
    } else {
        $store = load_json_store();
        $lvTarget = null;
        foreach ($store['leaves'] as &$lv) {
            if ($lv['id'] === $lvId && ($lv['tenant_id'] ?? $lv['tenantId'] ?? 'tenant-1') === $activeTenantId) {
                $lv['status'] = $status;
                $lv['reviewedBy'] = $user['username'];
                $lv['reviewedAt'] = gmdate('c');
                $lvTarget = $lv;
                break;
            }
        }
        unset($lv);
        save_json_store($store);
        if ($status === 'Approved' && $lvTarget) {
            sync_approved_leave_to_attendance(null, $activeTenantId, (string)$lvTarget['employeeId'], (string)$lvTarget['fromDate'], (string)$lvTarget['toDate']);
        }
    }
    write_audit_log($user['username'], $user['role'], 'LEAVE_' . strtoupper($status), 'Leaves', "{$status} leave request {$lvId}", 'Info');
    json_response(['ok' => true, 'id' => $lvId, 'status' => $status]);
}

if (preg_match('#^leaves/([^/]+)$#', $route, $m) && $method === 'DELETE') {
    require_operational_authority($user);
    $lvId = $m[1];
    if ($pdo) {
        $pdo->prepare('DELETE FROM leave_requests WHERE id = ? AND tenant_id = ?')->execute([$lvId, $activeTenantId]);
    } else {
        $store = load_json_store();
        $store['leaves'] = array_values(array_filter($store['leaves'], static fn($l) => !($l['id'] === $lvId && ($l['tenant_id'] ?? $l['tenantId'] ?? 'tenant-1') === $activeTenantId)));
        save_json_store($store);
    }
    write_audit_log($user['username'], $user['role'], 'LEAVE_DELETED', 'Leaves', "Deleted leave request {$lvId}", 'Warning');
    json_response(['ok' => true]);
}

if ($route === 'work-reports' && $method === 'POST') {
    if (($user['portal'] ?? '') === 'user' && ($user['role'] ?? '') === 'super_admin') {
        json_response([
            'error' => 'Super Admin (Nazim) is restricted to organization governance & setup. Delegate daily operations to Admin or Manager accounts.',
            'code' => 'GOVERNANCE_ROLE_ONLY',
        ], 403);
    }
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    if (empty($caps['dailyWorkReports'])) {
        json_response(['error' => 'Daily Work Reports require Premium Plan or Custom Add-On.'], 403);
    }
    $empId = (string)($user['employeeId'] ?? $input['employeeId'] ?? '');
    $date  = trim((string)($input['date'] ?? ist_today()));
    $summary = sanitize_plain_text($input['summary'] ?? '', 600);
    $tasks   = sanitize_plain_text($input['tasksCompleted'] ?? '', 1000);
    $hours   = (float)($input['hoursSpent'] ?? 7);
    $wrId    = 'wr-' . bin2hex(random_bytes(3));

    if ($pdo) {
        $empStmt = $pdo->prepare('SELECT employee_id, name, department FROM employees WHERE tenant_id = ? AND employee_id = ? LIMIT 1');
        $empStmt->execute([$activeTenantId, $empId]);
        $emp = $empStmt->fetch();
        if (!$emp) json_response(['error' => 'Employee not found.'], 404);

        $pdo->prepare('INSERT INTO work_reports (id, tenant_id, employee_id, report_date, summary, tasks_completed, hours_spent) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$wrId, $activeTenantId, $emp['employee_id'], $date, $summary, $tasks, $hours]);

        json_response([
            'id' => $wrId, 'employeeId' => $emp['employee_id'], 'employeeName' => $emp['name'],
            'department' => $emp['department'], 'date' => $date, 'summary' => $summary,
            'tasksCompleted' => $tasks, 'hoursSpent' => $hours, 'submittedAt' => gmdate('c'),
        ]);
    }
    $store = load_json_store();
    $rec = [
        'id' => $wrId, 'tenant_id' => $activeTenantId, 'employeeId' => $empId,
        'employeeName' => $user['displayName'] ?? $empId, 'department' => $user['department'] ?? '',
        'date' => $date, 'summary' => $summary, 'tasksCompleted' => $tasks, 'hoursSpent' => $hours, 'submittedAt' => gmdate('c'),
    ];
    array_unshift($store['work_reports'], $rec);
    save_json_store($store);
    json_response($rec);
}

// =========================================================================
// PAYROLL GENERATION, ITEM EDITING & WORKFLOW APPROVAL
// =========================================================================
if ($route === 'payroll/generate' && $method === 'POST') {
    require_operational_authority($user);
    $month = trim((string)($input['month'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}$/', $month)) {
        json_response(['error' => 'Valid YYYY-MM month is required.'], 400);
    }
    $ay = trim((string)($input['academicYear'] ?? '2026-2027')) ?: '2026-2027';
    $tenant = get_tenant_array($pdo, $activeTenantId);
    $caps   = build_capabilities($tenant['saasPlan'], $tenant['featureOverrides'] ?? []);
    $rules  = $tenant['payrollRules'];
    $workingDays = max(1, (int)$rules['workingDaysPerMonth']);
    $runId = $activeTenantId === 'tenant-1' ? "pay-{$month}" : "pay-{$activeTenantId}-{$month}";

    if ($pdo) {
        $exStmt = $pdo->prepare('SELECT status FROM payroll_runs WHERE id = ? AND tenant_id = ? LIMIT 1');
        $exStmt->execute([$runId, $activeTenantId]);
        if ($exStmt->fetchColumn() === 'Approved') {
            json_response(['error' => "Payroll for {$month} is already Approved and locked."], 400);
        }

        $existingItems = [];
        $itStmt = $pdo->prepare('SELECT employee_id, bonus_allowance, advance_deduction FROM payroll_items WHERE payroll_run_id = ?');
        $itStmt->execute([$runId]);
        foreach ($itStmt->fetchAll() as $ir) {
            $existingItems[$ir['employee_id']] = $ir;
        }

        $pdo->prepare('INSERT INTO payroll_runs (id, tenant_id, month, academic_year, status, generated_by) VALUES (?, ?, ?, ?, "Draft", ?) ON DUPLICATE KEY UPDATE academic_year = VALUES(academic_year), status = "Draft", generated_by = VALUES(generated_by), generated_at = UTC_TIMESTAMP()')
            ->execute([$runId, $activeTenantId, $month, $ay, $user['username']]);
        $pdo->prepare('DELETE FROM payroll_items WHERE payroll_run_id = ?')->execute([$runId]);

        $eStmt = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ? AND status = "Active" ORDER BY employee_id ASC');
        $eStmt->execute([$activeTenantId]);
        $emps = $eStmt->fetchAll();

        $attStmt = $pdo->prepare('SELECT attendance_date, status, late_minutes, overtime_minutes FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? AND attendance_date LIKE ?');
        $lvStmt  = $pdo->prepare('SELECT leave_type, from_date, to_date, days, status FROM leave_requests WHERE tenant_id = ? AND employee_id = ? AND status = "Approved" AND from_date <= ? AND to_date >= ?');
        $insItem = $pdo->prepare('INSERT INTO payroll_items (id, payroll_run_id, employee_id, present_days, absent_days, leave_days, late_minutes, overtime_minutes, earned_basic, overtime_pay, bonus_allowance, late_fine, advance_deduction, pf_deduction, esic_deduction, professional_tax, tds_deduction, gross_earnings, total_deductions, net_payable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

        $monthStart = $month . '-01';
        $monthEnd   = sprintf('%s-%02d', $month, (int)date('t', strtotime($monthStart)));
        $tenantGrace = (int)($rules['lateGraceMinutes'] ?? 10);

        $totalGross = 0.0;
        $totalDed   = 0.0;
        $totalNet   = 0.0;

        foreach ($emps as $emp) {
            $attStmt->execute([$activeTenantId, $emp['employee_id'], $month . '%']);
            $logs = $attStmt->fetchAll();

            $lvStmt->execute([$activeTenantId, $emp['employee_id'], $monthEnd, $monthStart]);
            $empLeaves = $lvStmt->fetchAll();
            $lvBreakdown = calculate_month_leave_breakdown($empLeaves, $logs, $month);
            $paidLeaveDays   = $lvBreakdown['paidLeaveDays'];
            $unpaidLeaveDays = $lvBreakdown['unpaidLeaveDays'];

            $recPresent = 0.0;
            $markedWorkOrAbsentLogs = 0;
            $lateMin = 0;
            $otMin   = 0;
            foreach ($logs as $l) {
                $st = (string)$l['status'];
                if ($st === 'Present' || $st === 'Late') {
                    $recPresent += 1.0;
                    $markedWorkOrAbsentLogs++;
                } elseif ($st === 'Half Day') {
                    $recPresent += 0.5;
                    $markedWorkOrAbsentLogs++;
                } elseif ($st === 'Absent') {
                    $markedWorkOrAbsentLogs++;
                }
                $lm = (int)$l['late_minutes'];
                if ($lm > $tenantGrace) {
                    $lateMin += $lm;
                }
                $otMin += (int)$l['overtime_minutes'];
            }

            if ($markedWorkOrAbsentLogs > 0) {
                $presentDays = min((float)$workingDays, $recPresent);
                $leaveDays   = min(max(0.0, (float)$workingDays - $presentDays), $paidLeaveDays);
                $absentDays  = max(0.0, (float)$workingDays - $presentDays - $leaveDays);
            } else {
                $leaveDays   = min((float)$workingDays, $paidLeaveDays);
                $absentDays  = min(max(0.0, (float)$workingDays - $leaveDays), $unpaidLeaveDays);
                $presentDays = max(0.0, (float)$workingDays - $leaveDays - $absentDays);
            }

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
        foreach (build_pdo_payroll_runs($pdo, $activeTenantId) as $r) {
            if ($r['id'] === $runId) json_response($r);
        }
    }

    $store = load_json_store();
    $exIdx = -1;
    foreach ($store['payroll_runs'] as $idx => $pr) {
        if (($pr['tenant_id'] ?? $pr['tenantId'] ?? 'tenant-1') === $activeTenantId && ($pr['month'] ?? '') === $month) {
            $exIdx = $idx;
            break;
        }
    }
    if ($exIdx >= 0 && ($store['payroll_runs'][$exIdx]['status'] ?? '') === 'Approved') {
        json_response(['error' => "Payroll for {$month} is already Approved and locked."], 400);
    }
    $tEmps = array_values(array_filter($store['employees'], static fn($e) => ($e['tenant_id'] ?? $e['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tAtt  = array_values(array_filter($store['attendance'], static fn($a) => ($a['tenant_id'] ?? $a['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $tLvs  = array_values(array_filter($store['leaves'], static fn($l) => ($l['tenant_id'] ?? $l['tenantId'] ?? 'tenant-1') === $activeTenantId));
    $run   = build_json_payroll_run($month, $ay, $tEmps, $tAtt, $tLvs, $tenant, $user['username'], 'Draft', $exIdx >= 0 ? ($store['payroll_runs'][$exIdx]['items'] ?? []) : []);
    if ($exIdx >= 0) $store['payroll_runs'][$exIdx] = $run;
    else array_unshift($store['payroll_runs'], $run);
    save_json_store($store);
    json_response($run);
}

if (preg_match('#^payroll/([^/]+)/item$#', $route, $m) && $method === 'PUT') {
    require_operational_authority($user);
    $runId = $m[1];
    $empId = (string)($input['employeeId'] ?? '');
    $bonus = max(0.0, (float)($input['bonusAllowance'] ?? 0));
    $adv   = max(0.0, (float)($input['advanceLoanDeduction'] ?? 0));

    if ($pdo) {
        $rStmt = $pdo->prepare('SELECT status FROM payroll_runs WHERE id = ? AND tenant_id = ? LIMIT 1');
        $rStmt->execute([$runId, $activeTenantId]);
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

        foreach (build_pdo_payroll_runs($pdo, $activeTenantId) as $r) {
            if ($r['id'] === $runId) json_response($r);
        }
    }

    $store = load_json_store();
    foreach ($store['payroll_runs'] as &$run) {
        if ($run['id'] === $runId && ($run['tenant_id'] ?? $run['tenantId'] ?? 'tenant-1') === $activeTenantId) {
            if (($run['status'] ?? '') === 'Approved') json_response(['error' => 'Cannot edit an Approved payroll run.'], 400);
            foreach ($run['items'] as &$it) {
                if ($it['employeeId'] === $empId) {
                    $it['bonusAllowance'] = $bonus;
                    $it['advanceLoanDeduction'] = $adv;
                    $it['grossEarnings'] = $it['earnedBasic'] + $it['overtimePay'] + $bonus;
                    $it['totalDeductions'] = $it['lateFineDeduction'] + $adv + $it['pfDeduction'] + $it['esicDeduction'] + $it['professionalTax'] + $it['tdsDeduction'];
                    $it['netPayable'] = max(0.0, $it['grossEarnings'] - $it['totalDeductions']);
                    break;
                }
            }
            unset($it);
            $run['totalGross'] = array_sum(array_column($run['items'], 'grossEarnings'));
            $run['totalDeductions'] = array_sum(array_column($run['items'], 'totalDeductions'));
            $run['totalNetPayable'] = array_sum(array_column($run['items'], 'netPayable'));
            save_json_store($store);
            json_response($run);
        }
    }
    json_response(['error' => 'Payroll run not found.'], 404);
}

if (preg_match('#^payroll/([^/]+)/status$#', $route, $m) && $method === 'PUT') {
    require_operational_authority($user);
    $runId  = $m[1];
    $status = (string)($input['status'] ?? 'Reviewed');
    if (!in_array($status, ['Draft', 'Reviewed', 'Approved'], true)) {
        json_response(['error' => 'Invalid payroll status.'], 400);
    }
    if ($pdo) {
        $curStmt = $pdo->prepare('SELECT status FROM payroll_runs WHERE id = ? AND tenant_id = ? LIMIT 1');
        $curStmt->execute([$runId, $activeTenantId]);
        $curStatus = $curStmt->fetchColumn();
        if (!$curStatus) json_response(['error' => 'Payroll run not found.'], 404);
        if ($curStatus === 'Approved' && $status === 'Draft' && $user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
            json_response(['error' => 'Only Nazim or Supreme Admin can reopen Approved payroll.'], 403);
        }

        if ($status === 'Reviewed') {
            $pdo->prepare('UPDATE payroll_runs SET status = "Reviewed", reviewed_by = ? WHERE id = ? AND tenant_id = ?')->execute([$user['username'], $runId, $activeTenantId]);
        } elseif ($status === 'Approved') {
            $pdo->prepare('UPDATE payroll_runs SET status = "Approved", approved_by = ?, approved_at = UTC_TIMESTAMP() WHERE id = ? AND tenant_id = ?')->execute([$user['username'], $runId, $activeTenantId]);
        } else {
            $pdo->prepare('UPDATE payroll_runs SET status = "Draft" WHERE id = ? AND tenant_id = ?')->execute([$runId, $activeTenantId]);
        }
        write_audit_log($user['username'], $user['role'], 'PAYROLL_' . strtoupper($status), 'Payroll', "Payroll run {$runId} transitioned to {$status}", $status === 'Approved' ? 'Warning' : 'Info');
        foreach (build_pdo_payroll_runs($pdo, $activeTenantId) as $r) {
            if ($r['id'] === $runId) json_response($r);
        }
    }
    $store = load_json_store();
    foreach ($store['payroll_runs'] as &$run) {
        if ($run['id'] === $runId && ($run['tenant_id'] ?? $run['tenantId'] ?? 'tenant-1') === $activeTenantId) {
            if (($run['status'] ?? '') === 'Approved' && $status === 'Draft' && $user['role'] !== 'vendor' && $user['role'] !== 'super_admin') {
                json_response(['error' => 'Only Nazim or Supreme Admin can reopen Approved payroll.'], 403);
            }
            $run['status'] = $status;
            if ($status === 'Reviewed') $run['reviewedBy'] = $user['username'];
            if ($status === 'Approved') {
                $run['approvedBy'] = $user['username'];
                $run['approvedAt'] = gmdate('c');
            }
            save_json_store($store);
            json_response($run);
        }
    }
    json_response(['error' => 'Payroll run not found.'], 404);
}

json_response(['error' => "Route /api/{$route} not found"], 404);
