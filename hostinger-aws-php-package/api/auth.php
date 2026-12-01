<?php
/**
 * Techno StaffPay ERP — Dual-Portal Authentication API
 * Enforces 5-attempt brute-force lockout (15 mins), Bcrypt/SHA-256 verification, and 30m idle timeout
 */
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';

$action = $_GET['action'] ?? '';
$input  = get_json_input();
$pdo    = get_pdo();

function check_lockout(string $key): ?int {
    $pdo = get_pdo();
    if ($pdo) {
        $stmt = $pdo->prepare('SELECT attempts, locked_until FROM login_attempts WHERE attempt_key = ?');
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        if ($row && $row['locked_until'] && strtotime($row['locked_until']) > time()) {
            return strtotime($row['locked_until']) - time();
        }
        return null;
    }
    $store = load_json_store();
    $rec = $store['login_attempts'][$key] ?? null;
    if ($rec && !empty($rec['locked_until']) && $rec['locked_until'] > time()) {
        return $rec['locked_until'] - time();
    }
    return null;
}

function record_failure(string $key): array {
    $pdo = get_pdo();
    $nowStr = gmdate('Y-m-d H:i:s');
    if ($pdo) {
        $stmt = $pdo->prepare('SELECT attempts FROM login_attempts WHERE attempt_key = ?');
        $stmt->execute([$key]);
        $attempts = ((int)($stmt->fetchColumn() ?: 0)) + 1;
        $lockedUntil = $attempts >= MAX_LOGIN_ATTEMPTS ? gmdate('Y-m-d H:i:s', time() + LOCKOUT_SECONDS) : null;
        $up = $pdo->prepare('INSERT INTO login_attempts (attempt_key, attempts, locked_until, last_attempt_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE attempts = VALUES(attempts), locked_until = VALUES(locked_until), last_attempt_at = VALUES(last_attempt_at)');
        $up->execute([$key, $attempts, $lockedUntil, $nowStr]);
        return ['locked' => $attempts >= MAX_LOGIN_ATTEMPTS, 'remaining' => max(0, MAX_LOGIN_ATTEMPTS - $attempts)];
    }
    $store = load_json_store();
    $attempts = ($store['login_attempts'][$key]['attempts'] ?? 0) + 1;
    $store['login_attempts'][$key] = [
        'attempts' => $attempts,
        'locked_until' => $attempts >= MAX_LOGIN_ATTEMPTS ? time() + LOCKOUT_SECONDS : null,
    ];
    save_json_store($store);
    return ['locked' => $attempts >= MAX_LOGIN_ATTEMPTS, 'remaining' => max(0, MAX_LOGIN_ATTEMPTS - $attempts)];
}

function clear_failures(string $key): void {
    $pdo = get_pdo();
    if ($pdo) {
        $pdo->prepare('DELETE FROM login_attempts WHERE attempt_key = ?')->execute([$key]);
        return;
    }
    $store = load_json_store();
    unset($store['login_attempts'][$key]);
    save_json_store($store);
}

if ($action === 'user-login') {
    $username = trim((string)($input['username'] ?? ''));
    $password = (string)($input['password'] ?? '');
    if ($username === '' || $password === '') {
        json_response(['error' => 'Username and password are required.'], 400);
    }

    $lockKey = 'user:' . strtolower($username);
    if ($rem = check_lockout($lockKey)) {
        json_response(['error' => 'Account locked for 15 minutes after 5 failed attempts.', 'remainingSeconds' => $rem], 429);
    }

    $found = null;
    if ($pdo) {
        $stmt = $pdo->prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1 LIMIT 1');
        $stmt->execute([$username]);
        $found = $stmt->fetch();
    } else {
        $store = load_json_store();
        foreach ($store['users'] as $u) {
            if (strcasecmp($u['username'], $username) === 0) {
                $found = $u;
                break;
            }
        }
    }

    $verified = $found && (password_verify($password, $found['password_hash']) || hash_equals(hash('sha256', $password), $found['password_hash']));
    if (!$verified) {
        $fail = record_failure($lockKey);
        write_audit_log($username, 'unknown', 'LOGIN_FAILED', 'Auth', $fail['locked'] ? 'Brute-force 15m lockout triggered' : 'Invalid password attempt', $fail['locked'] ? 'Critical' : 'Warning');
        json_response(['error' => $fail['locked'] ? 'Too many failed attempts. Locked for 15 minutes.' : "Invalid credentials. {$fail['remaining']} attempt(s) left."], $fail['locked'] ? 429 : 401);
    }

    clear_failures($lockKey);
    session_regenerate_id(true);
    $_SESSION['auth_user'] = [
        'id' => $found['id'],
        'username' => $found['username'],
        'displayName' => $found['display_name'],
        'role' => $found['role'],
        'portal' => 'user',
    ];
    $_SESSION['last_activity'] = time();
    write_audit_log($found['username'], $found['role'], 'LOGIN_SUCCESS', 'Auth', 'Authority portal login', 'Info');
    json_response(['user' => $_SESSION['auth_user']]);
}

if ($action === 'staff-login') {
    $empId = strtoupper(trim((string)($input['employeeId'] ?? '')));
    $cred  = trim((string)($input['credential'] ?? ''));
    if ($empId === '' || $cred === '') {
        json_response(['error' => 'Employee ID and Mobile/PIN are required.'], 400);
    }

    $lockKey = 'login:' . strtolower($empId);
    if ($rem = check_lockout($lockKey)) {
        json_response(['error' => 'Self-service login locked for 15 minutes.', 'remainingSeconds' => $rem], 429);
    }

    $emp = null;
    if ($pdo) {
        $stmt = $pdo->prepare('SELECT * FROM employees WHERE UPPER(employee_id) = ? AND status = "Active" LIMIT 1');
        $stmt->execute([$empId]);
        $emp = $stmt->fetch();
    }

    $valid = $emp && ($emp['phone'] === $cred || (!empty($emp['portal_pin_hash']) && password_verify($cred, $emp['portal_pin_hash'])));
    if (!$valid) {
        $fail = record_failure($lockKey);
        write_audit_log($empId, 'employee', 'STAFF_LOGIN_FAILED', 'Auth', 'Invalid self-service credentials', $fail['locked'] ? 'Critical' : 'Warning');
        json_response(['error' => $fail['locked'] ? 'Locked for 15 minutes.' : 'Invalid Employee ID or Mobile/PIN.'], $fail['locked'] ? 429 : 401);
    }

    clear_failures($lockKey);
    session_regenerate_id(true);
    $_SESSION['auth_user'] = [
        'id' => $emp['id'],
        'username' => $emp['employee_id'],
        'displayName' => $emp['name'],
        'role' => 'employee',
        'portal' => 'login',
        'employeeId' => $emp['employee_id'],
    ];
    $_SESSION['last_activity'] = time();
    write_audit_log($emp['employee_id'], 'employee', 'STAFF_LOGIN_SUCCESS', 'SelfService', 'Staff self-service login', 'Info');
    json_response(['user' => $_SESSION['auth_user']]);
}

if ($action === 'logout') {
    $user = $_SESSION['auth_user'] ?? null;
    if ($user) {
        write_audit_log($user['username'], $user['role'], 'LOGOUT', 'Auth', 'Signed out cleanly', 'Info');
    }
    session_unset();
    session_destroy();
    json_response(['ok' => true]);
}

json_response(['error' => 'Unsupported auth action'], 400);
