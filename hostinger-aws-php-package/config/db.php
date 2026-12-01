<?php
/**
 * Techno StaffPay ERP — PDO Database Connector + .env Loader + JSON Fallback + OWASP Security Helpers
 *
 * CRITICAL: Never hardcode production DB passwords here.
 * Credentials are loaded at runtime from server-side ../.env via getenv().
 */
declare(strict_types=1);

if (session_status() === PHP_SESSION_NONE) {
    ini_set('session.cookie_httponly', '1');
    ini_set('session.cookie_samesite', 'Strict');
    ini_set('session.use_strict_mode', '1');
    session_start();
}

define('IDLE_TIMEOUT_SECONDS', 1800); // 30 minutes
define('MAX_LOGIN_ATTEMPTS', 5);
define('LOCKOUT_SECONDS', 900); // 15 minutes
define('JSON_FALLBACK_FILE', __DIR__ . '/../data/erp-fallback.json');

/**
 * Safely parses ../.env (e.g. /public_html/payroll/.env on Hostinger) into getenv() / $_ENV.
 */
function load_env_file(string $envPath): void {
    static $loaded = false;
    if ($loaded) return;
    $loaded = true;

    if (!is_file($envPath) || !is_readable($envPath)) {
        return;
    }

    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) return;

    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $eqPos = strpos($trimmed, '=');
        if ($eqPos === false) continue;

        $key = trim(substr($trimmed, 0, $eqPos));
        $val = trim(substr($trimmed, $eqPos + 1));

        if (
            (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
            (str_starts_with($val, "'") && str_ends_with($val, "'"))
        ) {
            $val = substr($val, 1, -1);
        }

        $current = getenv($key);
        if ($key !== '' && ($current === false || $current === '')) {
            putenv("{$key}={$val}");
            $_ENV[$key] = $val;
            $_SERVER[$key] = $val;
        }
    }
}

load_env_file(__DIR__ . '/../.env');

function get_pdo(): ?PDO {
    static $pdo = null;
    static $attempted = false;
    if ($attempted) return $pdo;
    $attempted = true;

    $host = getenv('DB_HOST') ?: '127.0.0.1';
    $db   = getenv('DB_NAME') ?: 'techno_staffpay';
    $user = getenv('DB_USER') ?: 'root';
    $pass = getenv('DB_PASS') ?: '';

    try {
        $dsn = "mysql:host={$host};dbname={$db};charset=utf8mb4";
        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
    } catch (Throwable $e) {
        $pdo = null; // Automatically fall back to JSON store
    }
    return $pdo;
}

function load_json_store(): array {
    $dir = dirname(JSON_FALLBACK_FILE);
    if (!is_dir($dir)) mkdir($dir, 0750, true);
    if (file_exists(JSON_FALLBACK_FILE)) {
        $data = json_decode((string)file_get_contents(JSON_FALLBACK_FILE), true);
        if (is_array($data)) return $data;
    }
    $seed = [
        'tenant' => [
            'id' => 'tenant-1',
            'subdomain' => 'payroll.technoevident.tech',
            'brand' => 'TaleemPro',
            'institution_name' => 'Al-Noor International Academy & Trust',
            'institution_address' => '14-2-418, Mehdipatnam Educational Corridor, Hyderabad, Telangana 500028',
            'institution_phone' => '+91 40 2354 8810',
            'institution_email' => 'payroll@technoevident.tech',
            'saas_plan' => 'Premium',
            'license_expiry' => '2027-03-31',
            'license_status' => 'Active',
            'branches' => ['Main Campus', 'North Wing', 'City Center'],
            'geofence_enabled' => 1,
            'geofence_lat' => 17.385044,
            'geofence_lng' => 78.486671,
            'geofence_radius_m' => 250,
            'geofence_label' => 'Main Campus Academic Boundary',
            'pf_percent' => 12.0,
            'esic_percent' => 0.75,
            'esic_ceiling' => 21000,
            'pt_amount' => 200,
            'tds_percent' => 5.0,
            'late_fine_per_min' => 4.0,
            'overtime_multiplier' => 1.5,
            'working_days_month' => 26,
        ],
        'users' => [
            ['id' => 'usr-supreme', 'username' => 'supreme', 'display_name' => 'Techno Evident Supreme Admin', 'role' => 'vendor', 'branch' => 'All Branches', 'active' => 1, 'password_hash' => password_hash('Supreme@2026', PASSWORD_BCRYPT)],
            ['id' => 'usr-nazim', 'username' => 'nazim', 'display_name' => 'Maulana Rashid Ahmed (Nazim)', 'role' => 'super_admin', 'branch' => 'Main Campus', 'active' => 1, 'password_hash' => password_hash('Nazim@2026', PASSWORD_BCRYPT)],
            ['id' => 'usr-payroll', 'username' => 'payroll_admin', 'display_name' => 'Farhana Begum (Payroll Admin)', 'role' => 'admin', 'branch' => 'Main Campus', 'active' => 1, 'password_hash' => password_hash('Admin@2026', PASSWORD_BCRYPT)],
            ['id' => 'usr-hr', 'username' => 'hr_manager', 'display_name' => 'Tariq Mahmood (HR Manager)', 'role' => 'manager', 'branch' => 'North Wing', 'active' => 1, 'password_hash' => password_hash('Manager@2026', PASSWORD_BCRYPT)],
        ],
        'shifts' => [
            ['id' => 'shift-morning', 'name' => 'Morning Academic Shift', 'code' => 'MRN-01', 'start_time' => '08:30', 'end_time' => '15:30', 'grace_minutes' => 10, 'break_minutes' => 30, 'half_day_hours' => 3.5, 'full_day_hours' => 7.0, 'branch' => 'Main Campus'],
            ['id' => 'shift-admin', 'name' => 'General Administrative Shift', 'code' => 'ADM-01', 'start_time' => '09:30', 'end_time' => '17:30', 'grace_minutes' => 15, 'break_minutes' => 45, 'half_day_hours' => 4.0, 'full_day_hours' => 8.0, 'branch' => 'Main Campus'],
        ],
        'employees' => [],
        'devices' => [],
        'attendance' => [],
        'corrections' => [],
        'leaves' => [],
        'work_reports' => [],
        'payroll_runs' => [],
        'sessions' => [],
        'login_attempts' => [],
        'audit_logs' => [],
    ];
    save_json_store($seed);
    return $seed;
}

function save_json_store(array $data): void {
    file_put_contents(JSON_FALLBACK_FILE, json_encode($data, JSON_PRETTY_PRINT), LOCK_EX);
}

function json_response(array $payload, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload);
    exit;
}

function get_json_input(): array {
    $raw = file_get_contents('php://input');
    $decoded = json_decode($raw ?: '{}', true);
    return is_array($decoded) ? $decoded : [];
}

function get_bearer_token(): ?string {
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($auth === '' && function_exists('getallheaders')) {
        $hdrs = getallheaders();
        foreach ($hdrs as $k => $v) {
            if (strcasecmp((string)$k, 'Authorization') === 0) {
                $auth = (string)$v;
                break;
            }
        }
    }
    if (preg_match('/Bearer\s+(.+)/i', $auth, $m)) {
        return trim($m[1]);
    }
    $xToken = $_SERVER['HTTP_X_SESSION_TOKEN'] ?? '';
    return $xToken !== '' ? trim($xToken) : null;
}

function sanitize_csv_cell($value): string {
    $str = (string)($value ?? '');
    if (preg_match('/^[\s]*[=+\-@\t\r]/', $str)) {
        $str = "'" . $str;
    }
    return '"' . str_replace('"', '""', $str) . '"';
}

function enforce_idle_session(): array {
    // Support Bearer token sessions first (stateless across Apache/PHP workers)
    $token = get_bearer_token();
    if ($token !== null) {
        $pdo = get_pdo();
        if ($pdo) {
            try {
                $stmt = $pdo->prepare('SELECT * FROM api_sessions WHERE token = ? LIMIT 1');
                $stmt->execute([$token]);
                $sess = $stmt->fetch();
                if ($sess) {
                    $last = strtotime((string)$sess['last_activity_at']);
                    if ((time() - $last) > IDLE_TIMEOUT_SECONDS) {
                        $pdo->prepare('DELETE FROM api_sessions WHERE token = ?')->execute([$token]);
                        json_response(['error' => 'Session expired after 30 minutes of inactivity.', 'code' => 'SESSION_IDLE_EXPIRED'], 401);
                    }
                    $pdo->prepare('UPDATE api_sessions SET last_activity_at = UTC_TIMESTAMP() WHERE token = ?')->execute([$token]);
                    $decodedUser = json_decode((string)$sess['user_json'], true);
                    if (is_array($decodedUser)) return $decodedUser;
                }
            } catch (Throwable $e) {
                // fallback to PHP session / JSON
            }
        } else {
            $store = load_json_store();
            $sess = $store['sessions'][$token] ?? null;
            if ($sess) {
                if ((time() - (int)$sess['last_activity']) > IDLE_TIMEOUT_SECONDS) {
                    unset($store['sessions'][$token]);
                    save_json_store($store);
                    json_response(['error' => 'Session expired after 30 minutes of inactivity.', 'code' => 'SESSION_IDLE_EXPIRED'], 401);
                }
                $store['sessions'][$token]['last_activity'] = time();
                save_json_store($store);
                return $sess['user'];
            }
        }
    }

    if (empty($_SESSION['auth_user'])) {
        json_response(['error' => 'Authentication required', 'code' => 'UNAUTHORIZED'], 401);
    }
    $now = time();
    if (!empty($_SESSION['last_activity']) && ($now - (int)$_SESSION['last_activity']) > IDLE_TIMEOUT_SECONDS) {
        session_unset();
        session_destroy();
        json_response(['error' => 'Session expired after 30 minutes of inactivity.', 'code' => 'SESSION_IDLE_EXPIRED'], 401);
    }
    $_SESSION['last_activity'] = $now;
    return $_SESSION['auth_user'];
}

function write_audit_log(string $actor, string $role, string $action, string $module, string $details, string $severity = 'Info'): void {
    $ip = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
    $pdo = get_pdo();
    if ($pdo) {
        try {
            $stmt = $pdo->prepare('INSERT INTO security_audit_logs (id, actor, role, action, module, ip_address, details, severity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
            $stmt->execute([bin2hex(random_bytes(8)), $actor, $role, $action, $module, $ip, $details, $severity]);
            return;
        } catch (Throwable $e) {
            // fallback
        }
    }
    $store = load_json_store();
    array_unshift($store['audit_logs'], [
        'id' => bin2hex(random_bytes(8)),
        'timestamp' => gmdate('c'),
        'actor' => $actor,
        'role' => $role,
        'action' => $action,
        'module' => $module,
        'ip_address' => $ip,
        'details' => $details,
        'severity' => $severity,
    ]);
    save_json_store($store);
}

function plan_rank(string $plan): int {
    return match ($plan) {
        'Premium' => 4,
        'Advance' => 3,
        'Standard' => 2,
        default => 1,
    };
}
