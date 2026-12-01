<?php
/**
 * Techno StaffPay ERP — Attendance, GPS Geofence Check-In & Audit Corrections API
 */
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';

$user   = enforce_idle_session();
$action = $_GET['action'] ?? 'list';
$input  = get_json_input();
$pdo    = get_pdo();

function haversine_meters(float $lat1, float $lon1, float $lat2, float $lon2): int {
    $r = 6371000.0;
    $dLat = deg2rad($lat2 - $lat1);
    $dLon = deg2rad($lon2 - $lon1);
    $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * (sin($dLon / 2) ** 2);
    return (int)round($r * 2 * atan2(sqrt($a), sqrt(1 - $a)));
}

if (!$pdo) {
    $store = load_json_store();
    json_response(['attendance' => $store['attendance']]);
}

$tenant = $pdo->query('SELECT * FROM tenants LIMIT 1')->fetch();
$rank   = plan_rank($tenant['saas_plan'] ?? 'Basic');

if ($action === 'list') {
    if ($user['portal'] === 'login') {
        $stmt = $pdo->prepare('SELECT * FROM attendance_logs WHERE employee_id = ? ORDER BY attendance_date DESC LIMIT 90');
        $stmt->execute([$user['employeeId']]);
        json_response(['attendance' => $stmt->fetchAll()]);
    }
    $rows = $pdo->query('SELECT * FROM attendance_logs ORDER BY attendance_date DESC LIMIT 200')->fetchAll();
    json_response(['attendance' => $rows]);
}

if ($action === 'gps-checkin') {
    if ($rank < 4) json_response(['error' => 'GPS Geofenced Self Check-In requires Premium Plan.'], 403);
    $lat = (float)($input['latitude'] ?? 0);
    $lng = (float)($input['longitude'] ?? 0);
    $dist = haversine_meters($lat, $lng, (float)$tenant['geofence_lat'], (float)$tenant['geofence_lng']);
    if ((int)$tenant['geofence_enabled'] === 1 && $dist > (int)$tenant['geofence_radius_m']) {
        json_response(['error' => "Outside campus geofence ({$dist}m away; max {$tenant['geofence_radius_m']}m)."], 403);
    }
    $today = gmdate('Y-m-d');
    $nowHM = gmdate('H:i');
    $empId = $user['employeeId'];
    $stmt = $pdo->prepare('INSERT INTO attendance_logs (id, tenant_id, employee_id, attendance_date, sign_in, status, source, gps_lat, gps_lng) VALUES (?, ?, ?, ?, ?, "Present", "GPS Mobile", ?, ?) ON DUPLICATE KEY UPDATE sign_out = ?');
    $stmt->execute([bin2hex(random_bytes(8)), $tenant['id'], $empId, $today, $nowHM, $lat, $lng, $nowHM]);
    write_audit_log($empId, 'employee', 'GPS_ATTENDANCE', 'SelfService', "GPS punch at {$nowHM} ({$dist}m)", 'Info');
    json_response(['ok' => true, 'distanceMeters' => $dist, 'time' => $nowHM]);
}

if ($action === 'correct') {
    if ($user['portal'] !== 'user') json_response(['error' => 'Authority access required'], 403);
    if ($rank < 2) json_response(['error' => 'Attendance corrections require Standard Plan or higher.'], 403);
    $attId = (string)($input['attendanceId'] ?? '');
    $newIn = $input['newSignIn'] ?? null;
    $newOut = $input['newSignOut'] ?? null;
    $reason = trim((string)($input['reason'] ?? ''));
    if ($attId === '' || $reason === '') json_response(['error' => 'Attendance ID and reason required.'], 400);

    $cur = $pdo->prepare('SELECT * FROM attendance_logs WHERE id = ?');
    $cur->execute([$attId]);
    $row = $cur->fetch();
    if (!$row) json_response(['error' => 'Record not found'], 404);

    $pdo->prepare('INSERT INTO attendance_corrections (id, attendance_id, employee_id, old_sign_in, old_sign_out, new_sign_in, new_sign_out, reason, corrected_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([bin2hex(random_bytes(8)), $attId, $row['employee_id'], $row['sign_in'], $row['sign_out'], $newIn, $newOut, $reason, $user['username']]);

    $pdo->prepare('UPDATE attendance_logs SET sign_in = ?, sign_out = ? WHERE id = ?')->execute([$newIn, $newOut, $attId]);
    write_audit_log($user['username'], $user['role'], 'ATTENDANCE_CORRECTED', 'Attendance', "Corrected {$row['employee_id']} ({$row['attendance_date']}) | {$reason}", 'Warning');
    json_response(['ok' => true]);
}

json_response(['error' => 'Unsupported action'], 400);
