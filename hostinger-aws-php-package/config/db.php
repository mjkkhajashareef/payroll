<?php
/**
 * Techno StaffPay ERP — PDO Database Connector + JSON Fallback + OWASP Security Helpers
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
            'subdomain' => 'payroll.taleempro.com',
            'brand' => 'TaleemPro',
            'institution_name' => 'Al-Noor International Academy & Trust',
            'saas_plan' => 'Premium',
            'pf_percent' => 12.0,
            'esic_percent' => 0.75,
            'esic_ceiling' => 21000,
            'pt_amount' => 200,
            'tds_percent' => 5.0,
            'late_fine_per_min' => 4.0,
            'overtime_multiplier' => 1.5,
            'working_days_month' => 26,
            'geofence_lat' => 17.385044,
            'geofence_lng' => 78.486671,
            'geofence_radius_m' => 250,
        ],
        'users' => [
            ['id' => 'usr-supreme', 'username' => 'supreme', 'display_name' => 'Supreme Vendor Admin', 'role' => 'vendor', 'password_hash' => password_hash('Supreme@2026', PASSWORD_BCRYPT)],
            ['id' => 'usr-nazim', 'username' => 'nazim', 'display_name' => 'Nazim Super Admin', 'role' => 'super_admin', 'password_hash' => password_hash('Nazim@2026', PASSWORD_BCRYPT)],
        ],
        'employees' => [],
        'devices' => [],
        'attendance' => [],
        'payroll_runs' => [],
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

function sanitize_csv_cell($value): string {
    $str = (string)($value ?? '');
    if (preg_match('/^[\s]*[=+\-@\t\r]/', $str)) {
        $str = "'" . $str;
    }
    return '"' . str_replace('"', '""', $str) . '"';
}

function enforce_idle_session(): array {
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
        $stmt = $pdo->prepare('INSERT INTO security_audit_logs (id, actor, role, action, module, ip_address, details, severity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([bin2hex(random_bytes(8)), $actor, $role, $action, $module, $ip, $details, $severity]);
        return;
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
