<?php
/**
 * Techno StaffPay ERP — Universal Biometric Cloud Push Webhook
 * Supports eSSL, ZKTeco ADMS, Matrix, Realtime, BioMax, Hikvision (Multi-Tenant Scoped)
 */
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['error' => 'POST required'], 405);
}

$input  = get_json_input();
$serial = strtoupper(trim((string)($input['serialNumber'] ?? ($_POST['serialNumber'] ?? ''))));
$token  = trim((string)($_SERVER['HTTP_X_DEVICE_TOKEN'] ?? ($input['pushToken'] ?? ($_POST['pushToken'] ?? ''))));
$bioId  = trim((string)($input['biometricId'] ?? ($_POST['biometricId'] ?? '')));
$rawTs  = trim((string)($input['timestamp'] ?? ($_POST['timestamp'] ?? '')));

if ($bioId === '' || ($serial === '' && $token === '')) {
    json_response(['error' => 'serialNumber/pushToken and biometricId are required.'], 400);
}

$istTz = new DateTimeZone('Asia/Kolkata');
if ($rawTs === '') {
    $dt = new DateTimeImmutable('now', $istTz);
} else {
    try {
        $dt = (new DateTimeImmutable($rawTs, $istTz))->setTimezone($istTz);
    } catch (Throwable $e) {
        $parsedUnix = strtotime($rawTs);
        $dt = $parsedUnix !== false
            ? (new DateTimeImmutable('@' . $parsedUnix))->setTimezone($istTz)
            : new DateTimeImmutable('now', $istTz);
    }
}
$attDate   = $dt->format('Y-m-d');
$punchHHMM = $dt->format('H:i');

$pdo = get_pdo();
if (!$pdo) {
    write_audit_log($serial ?: 'BIOMETRIC', 'biometric_device', 'BIOMETRIC_CLOUD_PUSH', 'Biometric', "JSON Fallback recorded punch for BioID {$bioId} at {$attDate} {$punchHHMM}", 'Info');
    json_response(['ok' => true, 'mode' => 'json_fallback', 'biometricId' => $bioId, 'date' => $attDate, 'time' => $punchHHMM]);
}

$devStmt = $pdo->prepare('SELECT * FROM biometric_devices WHERE serial_number = ? OR push_token = ? LIMIT 1');
$devStmt->execute([$serial, $token]);
$device = $devStmt->fetch();

if (!$device || ($token !== '' && !hash_equals((string)$device['push_token'], $token))) {
    json_response(['error' => 'Unauthorized Biometric Device Token'], 401);
}

$tenantId = (string)$device['tenant_id'];
$tStmt = $pdo->prepare('SELECT * FROM tenants WHERE id = ? LIMIT 1');
$tStmt->execute([$tenantId]);
$tenant = $tStmt->fetch();
if (!$tenant) {
    json_response(['error' => 'Organization not found for device.'], 404);
}

$meta = parse_tenant_branches_meta($tenant);
$rawLicStatus = (string)($tenant['license_status'] ?? 'Active');
$licStatus = ($rawLicStatus === 'Suspended' && !empty($meta['billingHold'])) ? 'On Hold' : $rawLicStatus;
if (in_array($licStatus, ['On Hold', 'Suspended'], true)) {
    json_response(['error' => "Organization subscription is {$licStatus}.", 'code' => 'SUBSCRIPTION_HOLD'], 403);
}
$isDeviceDisabled = in_array((string)($device['status'] ?? 'Online'), ['Disabled', 'Offline'], true)
    || in_array((string)($device['id'] ?? ''), $meta['disabledDeviceIds'], true);
if ($isDeviceDisabled) {
    write_audit_log((string)$device['serial_number'], 'biometric_device', 'BIOMETRIC_PUSH_BLOCKED', 'Biometric', "Blocked cloud push from disabled/offline device {$device['serial_number']} (BioID {$bioId})", 'Warning');
    json_response([
        'error' => "Biometric device {$device['serial_number']} is currently disabled/offline. Incoming punches are blocked.",
        'code' => 'DEVICE_DISABLED',
    ], 403);
}
$caps = build_capabilities((string)($tenant['saas_plan'] ?? 'Basic'), $meta['featureOverrides']);
if (empty($caps['biometricIntegration'])) {
    json_response(['error' => 'Biometric Cloud Push requires Advance Plan or a Custom Biometric Add-On.'], 403);
}

$empStmt = $pdo->prepare('SELECT * FROM employees WHERE tenant_id = ? AND biometric_id = ? AND status = "Active" LIMIT 1');
$empStmt->execute([$tenantId, $bioId]);
$emp = $empStmt->fetch();
if (!$emp) {
    json_response(['error' => "No active employee mapped to Biometric ID {$bioId}"], 404);
}

$attStmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ? LIMIT 1');
$attStmt->execute([$tenantId, $emp['employee_id'], $attDate]);
$existing = $attStmt->fetch();

$shiftStmt = $pdo->prepare('SELECT * FROM shifts WHERE id = ? AND tenant_id = ? LIMIT 1');
$shiftStmt->execute([$emp['shift_id'], $tenantId]);
$shift = $shiftStmt->fetch() ?: null;

$shiftStart  = (string)($shift['start_time'] ?? '09:00');
$shiftEnd    = (string)($shift['end_time'] ?? '17:00');
$shiftGrace  = (int)($shift['grace_minutes'] ?? 10);
$tenantGrace = (int)($tenant['late_grace_minutes'] ?? 10);
$graceMins   = max($shiftGrace, $tenantGrace);
$halfHours   = (float)($shift['half_day_hours'] ?? 4.0);
$breakMins   = $existing ? (int)$existing['break_minutes'] : (int)($shift['break_minutes'] ?? 0);

$toMinutes = static function (string $hhmm): int {
    $parts = explode(':', $hhmm);
    if (count($parts) < 2) return 0;
    return ((int)$parts[0]) * 60 + ((int)$parts[1]);
};

$punches = [];
if ($existing) {
    $decoded = !empty($existing['raw_punches_json']) ? json_decode((string)$existing['raw_punches_json'], true) : [];
    if (is_array($decoded)) $punches = $decoded;
    if (!empty($existing['sign_in']) && !in_array($existing['sign_in'], $punches, true)) {
        $punches[] = $existing['sign_in'];
    }
}
$punches[] = $punchHHMM;
$punches = array_values(array_unique($punches));
sort($punches);

$signIn  = $punches[0];
$signOut = count($punches) > 1 ? $punches[count($punches) - 1] : null;

$inMins  = $toMinutes($signIn);
$lateMinutes = ($inMins > ($toMinutes($shiftStart) + $graceMins)) ? ($inMins - $toMinutes($shiftStart)) : 0;

$workingMinutes  = 0;
$overtimeMinutes = 0;
if ($signOut) {
    $outMins = $toMinutes($signOut);
    $workingMinutes = max(0, $outMins - $inMins - $breakMins);
    if ($outMins > $toMinutes($shiftEnd)) {
        $overtimeMinutes = $outMins - $toMinutes($shiftEnd);
    }
}
$status = $lateMinutes > 0 ? 'Late' : 'Present';
if ($signOut && $workingMinutes < (int)round($halfHours * 60)) {
    $status = 'Half Day';
}

if ($existing) {
    $attId = (string)$existing['id'];
    $upd = $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ?, working_minutes = ?, late_minutes = ?, overtime_minutes = ?, status = ?, source = "Biometric Cloud", device_serial = ?, raw_punches_json = ? WHERE id = ?');
    $upd->execute([$signIn, $signOut, $workingMinutes, $lateMinutes, $overtimeMinutes, $status, $device['serial_number'], json_encode($punches), $attId]);
} else {
    $attId = 'att-' . bin2hex(random_bytes(3));
    $ins = $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, shift_id, sign_in, sign_out, break_minutes, working_minutes, late_minutes, overtime_minutes, status, source, device_serial, raw_punches_json) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, 0, ?, "Biometric Cloud", ?, ?)');
    $ins->execute([$attId, $tenantId, $emp['employee_id'], $attDate, $emp['shift_id'], $signIn, $breakMins, $lateMinutes, $status, $device['serial_number'], json_encode($punches)]);
}

$pdo->prepare('UPDATE biometric_devices SET last_sync_at = UTC_TIMESTAMP(), total_punches_synced = total_punches_synced + 1 WHERE id = ?')->execute([$device['id']]);
write_audit_log((string)$device['serial_number'], 'biometric_device', 'BIOMETRIC_CLOUD_PUSH', 'Biometric', "Live punch for {$emp['employee_id']} at {$attDate} {$punchHHMM}", 'Info');

$attRecord = [
    'id' => $attId,
    'employeeId' => $emp['employee_id'],
    'employeeName' => $emp['name'],
    'biometricId' => $emp['biometric_id'] ?? $bioId,
    'branch' => $emp['branch'] ?? 'Main Campus',
    'date' => $attDate,
    'shiftId' => $emp['shift_id'] ?? '',
    'signIn' => $signIn,
    'signOut' => $signOut,
    'breakMinutes' => $breakMins,
    'workingMinutes' => $workingMinutes,
    'lateMinutes' => $lateMinutes,
    'overtimeMinutes' => $overtimeMinutes,
    'status' => $status,
    'source' => 'Biometric Cloud',
    'deviceSerial' => $device['serial_number'],
];

json_response(['ok' => true, 'attendance' => $attRecord]);
