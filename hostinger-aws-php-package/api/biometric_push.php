<?php
/**
 * Techno StaffPay ERP — Universal Biometric Cloud Push Webhook
 * Supports eSSL, ZKTeco ADMS, Matrix, Realtime, BioMax, Hikvision
 */
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['error' => 'POST required'], 405);
}

$input = get_json_input();
$serial = trim((string)($input['serialNumber'] ?? ($_POST['serialNumber'] ?? '')));
$token  = $_SERVER['HTTP_X_DEVICE_TOKEN'] ?? ($input['pushToken'] ?? ($_POST['pushToken'] ?? ''));
$bioId  = trim((string)($input['biometricId'] ?? ($_POST['biometricId'] ?? '')));
$ts     = trim((string)($input['timestamp'] ?? ($_POST['timestamp'] ?? gmdate('Y-m-d H:i:s'))));

if ($bioId === '' || ($serial === '' && $token === '')) {
    json_response(['error' => 'serialNumber/pushToken and biometricId are required.'], 400);
}

$pdo = get_pdo();
if (!$pdo) {
    $store = load_json_store();
    write_audit_log($serial ?: 'BIOMETRIC', 'biometric_device', 'BIOMETRIC_CLOUD_PUSH', 'Biometric', "JSON Fallback recorded punch for BioID {$bioId} at {$ts}", 'Info');
    json_response(['ok' => true, 'mode' => 'json_fallback', 'biometricId' => $bioId, 'timestamp' => $ts]);
}

// Check SaaS Plan Tier (Advance = rank 3+)
$tenant = $pdo->query('SELECT saas_plan FROM tenants LIMIT 1')->fetch();
if (!$tenant || plan_rank($tenant['saas_plan']) < 3) {
    json_response(['error' => 'Biometric Cloud Push requires Advance or Premium Plan.'], 403);
}

$devStmt = $pdo->prepare('SELECT * FROM biometric_devices WHERE serial_number = ? OR push_token = ? LIMIT 1');
$devStmt->execute([$serial, $token]);
$device = $devStmt->fetch();

if (!$device || ($token !== '' && !hash_equals($device['push_token'], $token))) {
    json_response(['error' => 'Unauthorized Biometric Device Token'], 401);
}

$empStmt = $pdo->prepare('SELECT * FROM employees WHERE biometric_id = ? AND status = "Active" LIMIT 1');
$empStmt->execute([$bioId]);
$emp = $empStmt->fetch();
if (!$emp) {
    json_response(['error' => "No active employee mapped to Biometric ID {$bioId}"], 404);
}

$dt = new DateTimeImmutable($ts);
$attDate = $dt->format('Y-m-d');
$punchHHMM = $dt->format('H:i');

$attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE employee_id = ? AND attendance_date = ? LIMIT 1');
$attStmt->execute([$emp['employee_id'], $attDate]);
$existing = $attStmt->fetch();

$shiftStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? LIMIT 1');
$shiftStmt->execute([$emp['shift_id']]);
$shift = $shiftStmt->fetch();
$shiftStart = $shift['start_time'] ?? '09:00';
$shiftEnd   = $shift['end_time'] ?? '17:00';
$graceMins  = (int)($shift['grace_minutes'] ?? 10);

$toMinutes = static function (string $hhmm): int {
    [$h, $m] = array_map('intval', explode(':', $hhmm));
    return $h * 60 + $m;
};

$signIn  = $existing['sign_in'] ?? $punchHHMM;
$signOut = $existing ? $punchHHMM : null;
if ($existing && $toMinutes($punchHHMM) < $toMinutes($signIn)) {
    $signOut = $signIn;
    $signIn  = $punchHHMM;
}

$lateMinutes = max(0, $toMinutes($signIn) - ($toMinutes($shiftStart) + $graceMins));
if ($lateMinutes > 0) $lateMinutes = $toMinutes($signIn) - $toMinutes($shiftStart);

$workingMinutes = $signOut ? max(0, $toMinutes($signOut) - $toMinutes($signIn) - (int)($shift['break_minutes'] ?? 0)) : 0;
$overtimeMinutes = ($signOut && $toMinutes($signOut) > $toMinutes($shiftEnd)) ? ($toMinutes($signOut) - $toMinutes($shiftEnd)) : 0;
$status = $lateMinutes > 0 ? 'Late' : 'Present';

if ($existing) {
    $upd = $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ?, source = "Biometric Cloud", device_serial = ? WHERE id = ?');
    $upd->execute([$signIn, $signOut, $workingMinutes, $lateMinutes, $overtimeMinutes, $status, $device['serial_number'], $existing['id']]);
} else {
    $ins = $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, working_minutes, late_minutes, overtime_minutes, status, source, device_serial) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "Biometric Cloud", ?)');
    $ins->execute([bin2hex(random_bytes(8)), $device['tenant_id'], $emp['employee_id'], $attDate, $emp['shift_id'], $signIn, $signOut, $workingMinutes, $lateMinutes, $overtimeMinutes, $status, $device['serial_number']]);
}

$pdo->prepare('UPDATE biometric_devices SET last_sync_at = NOW(), status = "Online", total_punches_synced = total_punches_synced + 1 WHERE id = ?')->execute([$device['id']]);
write_audit_log($device['serial_number'], 'biometric_device', 'BIOMETRIC_CLOUD_PUSH', 'Biometric', "Live punch for {$emp['employee_id']} at {$attDate} {$punchHHMM}", 'Info');

$attRecord = [
    'id' => $existing['id'] ?? '',
    'employeeId' => $emp['employee_id'],
    'employeeName' => $emp['name'],
    'biometricId' => $emp['biometric_id'] ?? $bioId,
    'branch' => $emp['branch'] ?? 'Main Campus',
    'date' => $attDate,
    'shiftId' => $emp['shift_id'] ?? '',
    'signIn' => $signIn,
    'signOut' => $signOut,
    'breakMinutes' => (int)($shift['break_minutes'] ?? 0),
    'workingMinutes' => $workingMinutes,
    'lateMinutes' => $lateMinutes,
    'overtimeMinutes' => $overtimeMinutes,
    'status' => $status,
    'source' => 'Biometric Cloud',
    'deviceSerial' => $device['serial_number'],
];

json_response(['ok' => true, 'attendance' => $attRecord]);

