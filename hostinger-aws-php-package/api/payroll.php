<?php
/**
 * Techno StaffPay ERP — Monthly Payroll Calculation & Statutory Engine (PF 12%, ESIC 0.75%, PT, TDS)
 */
declare(strict_types=1);
require_once __DIR__ . '/../config/db.php';

$user   = enforce_idle_session();
$action = $_GET['action'] ?? 'list';
$input  = get_json_input();
$pdo    = get_pdo();

if (!$pdo) {
    $store = load_json_store();
    json_response(['payrollRuns' => $store['payroll_runs']]);
}

$tenant = $pdo->query('SELECT * FROM tenants LIMIT 1')->fetch();
$rank   = plan_rank($tenant['saas_plan'] ?? 'Basic');

if ($action === 'list') {
    $runs = $pdo->query('SELECT * FROM payroll_runs ORDER BY month DESC')->fetchAll();
    foreach ($runs as &$r) {
        $stmt = $pdo->prepare('SELECT * FROM payroll_items WHERE payroll_run_id = ?');
        $stmt->execute([$r['id']]);
        $items = $stmt->fetchAll();
        if ($user['portal'] === 'login') {
            $items = array_values(array_filter($items, static fn($i) => $i['employee_id'] === $user['employeeId']));
        }
        $r['items'] = $items;
    }
    json_response(['payrollRuns' => $runs]);
}

if ($action === 'generate') {
    if ($user['portal'] !== 'user') json_response(['error' => 'Authority access required'], 403);
    $month = (string)($input['month'] ?? gmdate('Y-m'));
    $ay    = (string)($input['academicYear'] ?? '2026-2027');
    $workingDays = max(1, (int)$tenant['working_days_month']);

    $emps = $pdo->query('SELECT * FROM employees WHERE status = "Active"')->fetchAll();
    $runId = 'pay-' . $month;
    $totalGross = 0;
    $totalDed   = 0;
    $totalNet   = 0;

    $pdo->prepare('INSERT INTO payroll_runs (id, tenant_id, month, academic_year, status, generated_by) VALUES (?, ?, ?, ?, "Draft", ?) ON DUPLICATE KEY UPDATE generated_by = VALUES(generated_by)')
        ->execute([$runId, $tenant['id'], $month, $ay, $user['username']]);
    $pdo->prepare('DELETE FROM payroll_items WHERE payroll_run_id = ?')->execute([$runId]);

    $insItem = $pdo->prepare('INSERT INTO payroll_items (id, payroll_run_id, employee_id, present_days, absent_days, leave_days, earned_basic, overtime_pay, bonus_allowance, late_fine, advance_deduction, pf_deduction, esic_deduction, professional_tax, tds_deduction, gross_earnings, total_deductions, net_payable) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?)');

    foreach ($emps as $emp) {
        $attStmt = $pdo->prepare('SELECT status, late_minutes, overtime_minutes FROM attendance_logs WHERE employee_id = ? AND attendance_date LIKE ?');
        $attStmt->execute([$emp['employee_id'], $month . '%']);
        $logs = $attStmt->fetchAll();

        $present = 0.0;
        $lateMin = 0;
        $otMin   = 0;
        foreach ($logs as $l) {
            if ($l['status'] === 'Present' || $l['status'] === 'Late') $present += 1;
            elseif ($l['status'] === 'Half Day') $present += 0.5;
            $lateMin += (int)$l['late_minutes'];
            $otMin   += (int)$l['overtime_minutes'];
        }
        if (count($logs) === 0) $present = $workingDays;
        $absent = max(0, $workingDays - $present);

        $base = (float)$emp['monthly_salary'];
        $earned = round(($base / $workingDays) * $present);
        $otPay  = ($rank >= 2) ? round(($otMin / 60.0) * (($base / $workingDays) / 8.0) * (float)$tenant['overtime_multiplier']) : 0;
        $lateFine = ($rank >= 2) ? round($lateMin * (float)$tenant['late_fine_per_min']) : 0;

        // Indian Statutory Rules (Advance / Premium)
        $pf   = ($rank >= 3) ? round(min($earned, 15000) * ((float)$tenant['pf_percent'] / 100.0)) : 0;
        $esic = ($rank >= 3 && $base <= (int)$tenant['esic_ceiling']) ? round($earned * ((float)$tenant['esic_percent'] / 100.0)) : 0;
        $pt   = ($rank >= 3 && $earned >= 15000) ? (float)$tenant['pt_amount'] : 0;
        $tds  = ($rank >= 3 && $base >= 50000) ? round($earned * ((float)$tenant['tds_percent'] / 100.0)) : 0;

        $gross = $earned + $otPay;
        $ded   = $lateFine + $pf + $esic + $pt + $tds;
        $net   = max(0, $gross - $ded);

        $totalGross += $gross;
        $totalDed   += $ded;
        $totalNet   += $net;

        $insItem->execute([bin2hex(random_bytes(8)), $runId, $emp['employee_id'], $present, $absent, 0, $earned, $otPay, $lateFine, $pf, $esic, $pt, $tds, $gross, $ded, $net]);
    }

    $pdo->prepare('UPDATE payroll_runs SET total_gross = ?, total_deductions = ?, total_net_payable = ? WHERE id = ?')
        ->execute([$totalGross, $totalDed, $totalNet, $runId]);
    write_audit_log($user['username'], $user['role'], 'PAYROLL_CALCULATED', 'Payroll', "Calculated {$month} payroll (Net INR {$totalNet})", 'Info');
    json_response(['ok' => true, 'runId' => $runId, 'totalNetPayable' => $totalNet]);
}

if ($action === 'status') {
    if ($user['portal'] !== 'user') json_response(['error' => 'Authority access required'], 403);
    $runId  = (string)($input['runId'] ?? '');
    $status = (string)($input['status'] ?? 'Reviewed');
    if (!in_array($status, ['Draft', 'Reviewed', 'Approved'], true)) {
        json_response(['error' => 'Invalid status'], 400);
    }
    $pdo->prepare('UPDATE payroll_runs SET status = ?, approved_by = IF(? = "Approved", ?, approved_by) WHERE id = ?')
        ->execute([$status, $status, $user['username'], $runId]);
    write_audit_log($user['username'], $user['role'], 'PAYROLL_' . strtoupper($status), 'Payroll', "Payroll {$runId} marked {$status}", 'Warning');
    json_response(['ok' => true]);
}

json_response(['error' => 'Unsupported action'], 400);
