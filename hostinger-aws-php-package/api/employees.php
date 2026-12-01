<?php
/**
 * Techno StaffPay ERP — Employees CRUD & TaleemPro 17-Column CSV Import/Export
 */
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';

$user   = enforce_idle_session();
if ($user['portal'] !== 'user') json_response(['error' => 'Authority portal access required'], 403);

$action = $_GET['action'] ?? 'list';
$input  = get_json_input();
$pdo    = get_pdo();

if (!$pdo) {
    $store = load_json_store();
    json_response(['employees' => $store['employees']]);
}

$tenant = $pdo->query('SELECT * FROM tenants LIMIT 1')->fetch();
$rank   = plan_rank($tenant['saas_plan'] ?? 'Basic');

if ($action === 'list') {
    $rows = $pdo->query('SELECT * FROM employees ORDER BY employee_id ASC')->fetchAll();
    json_response(['employees' => $rows]);
}

if ($action === 'export-csv') {
    if ($rank < 2) json_response(['error' => 'CSV Export requires Standard Plan or higher'], 403);
    $rows = $pdo->query('SELECT e.*, s.code AS shift_code FROM employees e LEFT JOIN shifts s ON e.shift_id = s.id ORDER BY e.employee_id ASC')->fetchAll();
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="TaleemPro_Employees_Export.csv"');
    echo "Employee_ID,Name,Guardian_Name,Gender,Phone,Email,Department,Designation,Shift,Monthly_Salary,Biometric_ID,Bank_Name,Account_No,IFSC,PAN,UAN,Academic_Year\n";
    foreach ($rows as $r) {
        $cells = [
            $r['employee_id'], $r['name'], $r['guardian_name'], $r['gender'], $r['phone'], $r['email'],
            $r['department'], $r['designation'], $r['shift_code'] ?? 'MRN-01', $r['monthly_salary'],
            $r['biometric_id'], $r['bank_name'], $r['account_no'], $r['ifsc'], $r['pan'], $r['uan'], $r['academic_year'],
        ];
        echo implode(',', array_map('sanitize_csv_cell', $cells)) . "\n";
    }
    exit;
}

if ($action === 'import-csv') {
    if ($rank < 2) json_response(['error' => 'CSV Import requires Standard Plan or higher'], 403);
    $csvText = (string)($input['csvText'] ?? '');
    $lines   = array_values(array_filter(array_map('trim', preg_split('/\r?\n/', $csvText))));
    if (count($lines) < 2) json_response(['error' => 'CSV must contain header + data rows'], 400);

    $stmt = $pdo->prepare('INSERT INTO employees (id, tenant_id, employee_id, name, guardian_name, gender, phone, email, department, designation, monthly_salary, biometric_id, bank_name, account_no, ifsc, pan, uan, academic_year, joined_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURDATE()) ON DUPLICATE KEY UPDATE name = VALUES(name), phone = VALUES(phone), monthly_salary = VALUES(monthly_salary), biometric_id = VALUES(biometric_id)');

    $count = 0;
    for ($i = 1; $i < count($lines); $i++) {
        $cols = str_getcsv($lines[$i]);
        if (count($cols) < 10 || empty($cols[0]) || empty($cols[1])) continue;
        $stmt->execute([
            bin2hex(random_bytes(8)), $tenant['id'], strtoupper(trim($cols[0])), trim($cols[1]), trim($cols[2] ?? ''),
            trim($cols[3] ?? 'Male'), trim($cols[4] ?? ''), trim($cols[5] ?? ''), trim($cols[6] ?? 'General'),
            trim($cols[7] ?? 'Staff'), (float)($cols[9] ?? 20000), trim($cols[10] ?? ''), trim($cols[11] ?? ''),
            trim($cols[12] ?? ''), strtoupper(trim($cols[13] ?? '')), strtoupper(trim($cols[14] ?? '')),
            trim($cols[15] ?? ''), trim($cols[16] ?? '2026-2027'),
        ]);
        $count++;
    }
    write_audit_log($user['username'], $user['role'], 'TALEEMPRO_CSV_IMPORT', 'Employees', "Imported {$count} records via TaleemPro CSV", 'Info');
    json_response(['ok' => true, 'imported' => $count]);
}

json_response(['error' => 'Unsupported action'], 400);
