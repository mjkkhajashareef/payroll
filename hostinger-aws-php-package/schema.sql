-- Techno StaffPay — Biometric Attendance, Shift & Payroll ERP
-- MySQL 8.0+ Production Schema (UTF8MB4 / InnoDB)
-- Engineered by Techno Evident Pvt. Ltd.
-- Hostinger Shared Hosting: Import directly into your selected database (e.g. u295683133_staffpay) in phpMyAdmin.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `tenants` (
  `id` VARCHAR(36) PRIMARY KEY,
  `subdomain` VARCHAR(150) NOT NULL UNIQUE,
  `brand` ENUM('TaleemPro', 'EdSof', 'PhilSof') NOT NULL DEFAULT 'TaleemPro',
  `institution_name` VARCHAR(200) NOT NULL,
  `institution_address` TEXT,
  `institution_phone` VARCHAR(40),
  `institution_email` VARCHAR(120),
  `saas_plan` ENUM('Basic', 'Standard', 'Advance', 'Premium') NOT NULL DEFAULT 'Premium',
  `license_expiry` DATE NOT NULL,
  `license_status` ENUM('Active', 'Expiring Soon', 'On Hold', 'Suspended') NOT NULL DEFAULT 'Active',
  `branches_json` TEXT,
  `geofence_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `geofence_lat` DECIMAL(10,6) NOT NULL DEFAULT 17.385044,
  `geofence_lng` DECIMAL(10,6) NOT NULL DEFAULT 78.486671,
  `geofence_radius_m` INT NOT NULL DEFAULT 250,
  `geofence_label` VARCHAR(150) NOT NULL DEFAULT 'Main Campus Academic Boundary',
  `pf_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `pf_percent` DECIMAL(5,2) NOT NULL DEFAULT 12.00,
  `esic_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `esic_percent` DECIMAL(5,2) NOT NULL DEFAULT 0.75,
  `esic_ceiling` INT NOT NULL DEFAULT 21000,
  `pt_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `pt_amount` INT NOT NULL DEFAULT 200,
  `tds_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `tds_percent` DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  `late_grace_minutes` INT NOT NULL DEFAULT 10,
  `late_fine_per_min` DECIMAL(8,2) NOT NULL DEFAULT 4.00,
  `overtime_multiplier` DECIMAL(4,2) NOT NULL DEFAULT 1.50,
  `working_days_month` INT NOT NULL DEFAULT 26,
  `whatsapp_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `username` VARCHAR(80) NOT NULL UNIQUE,
  `display_name` VARCHAR(150) NOT NULL,
  `role` ENUM('vendor', 'super_admin', 'admin', 'manager') NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `branch` VARCHAR(100) NOT NULL DEFAULT 'Main Campus',
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_login_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `shifts` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `code` VARCHAR(30) NOT NULL,
  `start_time` CHAR(5) NOT NULL,
  `end_time` CHAR(5) NOT NULL,
  `grace_minutes` INT NOT NULL DEFAULT 10,
  `break_minutes` INT NOT NULL DEFAULT 30,
  `half_day_hours` DECIMAL(4,2) NOT NULL DEFAULT 4.00,
  `full_day_hours` DECIMAL(4,2) NOT NULL DEFAULT 8.00,
  `branch` VARCHAR(100) NOT NULL DEFAULT 'Main Campus',
  FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `employees` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `employee_id` VARCHAR(40) NOT NULL,
  `name` VARCHAR(150) NOT NULL,
  `guardian_name` VARCHAR(150),
  `gender` ENUM('Male', 'Female', 'Other') NOT NULL DEFAULT 'Male',
  `phone` VARCHAR(30) NOT NULL,
  `email` VARCHAR(150),
  `department` VARCHAR(100) NOT NULL,
  `designation` VARCHAR(120) NOT NULL,
  `branch` VARCHAR(100) NOT NULL DEFAULT 'Main Campus',
  `shift_id` VARCHAR(36),
  `monthly_salary` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `biometric_id` VARCHAR(50),
  `bank_name` VARCHAR(120),
  `account_no` VARCHAR(60),
  `ifsc` VARCHAR(20),
  `pan` VARCHAR(20),
  `uan` VARCHAR(30),
  `academic_year` VARCHAR(20) NOT NULL DEFAULT '2026-2027',
  `portal_pin_hash` VARCHAR(255) NULL,
  `status` ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  `joined_date` DATE NOT NULL,
  UNIQUE KEY `uq_tenant_emp` (`tenant_id`, `employee_id`),
  INDEX `idx_bio_id` (`biometric_id`),
  FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `biometric_devices` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `device_name` VARCHAR(150) NOT NULL,
  `serial_number` VARCHAR(80) NOT NULL,
  `brand` ENUM('eSSL', 'ZKTeco', 'Matrix', 'Realtime', 'BioMax', 'Hikvision', 'Generic') NOT NULL,
  `model` VARCHAR(80),
  `branch` VARCHAR(100) NOT NULL,
  `location` VARCHAR(120),
  `push_token` VARCHAR(120) NOT NULL,
  `last_sync_at` DATETIME NULL,
  `status` ENUM('Online', 'Offline', 'Disabled') NOT NULL DEFAULT 'Online',
  `total_punches_synced` INT NOT NULL DEFAULT 0,
  UNIQUE KEY `uq_tenant_serial` (`tenant_id`, `serial_number`),
  FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `attendance_logs` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `employee_id` VARCHAR(40) NOT NULL,
  `attendance_date` DATE NOT NULL,
  `shift_id` VARCHAR(36),
  `sign_in` CHAR(5) NULL,
  `sign_out` CHAR(5) NULL,
  `break_minutes` INT NOT NULL DEFAULT 0,
  `break_active_since` DATETIME NULL,
  `working_minutes` INT NOT NULL DEFAULT 0,
  `late_minutes` INT NOT NULL DEFAULT 0,
  `overtime_minutes` INT NOT NULL DEFAULT 0,
  `status` ENUM('Present', 'Late', 'Half Day', 'Absent', 'On Leave') NOT NULL DEFAULT 'Present',
  `source` ENUM('Manual', 'Biometric USB', 'Biometric Cloud', 'GPS Mobile') NOT NULL DEFAULT 'Manual',
  `device_serial` VARCHAR(80) NULL,
  `gps_lat` DECIMAL(10,6) NULL,
  `gps_lng` DECIMAL(10,6) NULL,
  `raw_punches_json` TEXT NULL,
  UNIQUE KEY `uq_emp_date` (`tenant_id`, `employee_id`, `attendance_date`),
  FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `attendance_corrections` (
  `id` VARCHAR(36) PRIMARY KEY,
  `attendance_id` VARCHAR(36) NOT NULL,
  `employee_id` VARCHAR(40) NOT NULL,
  `old_sign_in` CHAR(5) NULL,
  `old_sign_out` CHAR(5) NULL,
  `new_sign_in` CHAR(5) NULL,
  `new_sign_out` CHAR(5) NULL,
  `reason` TEXT NOT NULL,
  `corrected_by` VARCHAR(80) NOT NULL,
  `corrected_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `leave_requests` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `employee_id` VARCHAR(40) NOT NULL,
  `leave_type` ENUM('Casual', 'Sick', 'Earned', 'Unpaid') NOT NULL,
  `from_date` DATE NOT NULL,
  `to_date` DATE NOT NULL,
  `days` INT NOT NULL,
  `reason` TEXT NOT NULL,
  `status` ENUM('Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'Pending',
  `reviewed_by` VARCHAR(80) NULL,
  `reviewed_at` DATETIME NULL,
  `applied_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `work_reports` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `employee_id` VARCHAR(40) NOT NULL,
  `report_date` DATE NOT NULL,
  `summary` TEXT NOT NULL,
  `tasks_completed` TEXT NOT NULL,
  `hours_spent` DECIMAL(4,2) NOT NULL DEFAULT 7.00,
  `submitted_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payroll_runs` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `month` CHAR(7) NOT NULL,
  `academic_year` VARCHAR(20) NOT NULL,
  `status` ENUM('Draft', 'Reviewed', 'Approved') NOT NULL DEFAULT 'Draft',
  `generated_by` VARCHAR(80) NOT NULL,
  `reviewed_by` VARCHAR(80) NULL,
  `approved_by` VARCHAR(80) NULL,
  `approved_at` DATETIME NULL,
  `total_gross` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `total_deductions` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `total_net_payable` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `generated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_tenant_month` (`tenant_id`, `month`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payroll_items` (
  `id` VARCHAR(36) PRIMARY KEY,
  `payroll_run_id` VARCHAR(36) NOT NULL,
  `employee_id` VARCHAR(40) NOT NULL,
  `present_days` DECIMAL(5,2) NOT NULL,
  `absent_days` DECIMAL(5,2) NOT NULL,
  `leave_days` DECIMAL(5,2) NOT NULL,
  `late_minutes` INT NOT NULL DEFAULT 0,
  `overtime_minutes` INT NOT NULL DEFAULT 0,
  `earned_basic` DECIMAL(12,2) NOT NULL,
  `overtime_pay` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `bonus_allowance` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `late_fine` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `advance_deduction` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `pf_deduction` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `esic_deduction` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `professional_tax` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `tds_deduction` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `gross_earnings` DECIMAL(12,2) NOT NULL,
  `total_deductions` DECIMAL(12,2) NOT NULL,
  `net_payable` DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (`payroll_run_id`) REFERENCES `payroll_runs`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `api_sessions` (
  `token` VARCHAR(80) PRIMARY KEY,
  `user_json` TEXT NOT NULL,
  `last_activity_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `attempt_key` VARCHAR(160) PRIMARY KEY,
  `attempts` INT NOT NULL DEFAULT 0,
  `locked_until` DATETIME NULL,
  `last_attempt_at` DATETIME NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `security_audit_logs` (
  `id` VARCHAR(36) PRIMARY KEY,
  `timestamp` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `actor` VARCHAR(80) NOT NULL,
  `role` VARCHAR(40) NOT NULL,
  `action` VARCHAR(80) NOT NULL,
  `module` VARCHAR(60) NOT NULL,
  `ip_address` VARCHAR(45) NOT NULL,
  `details` TEXT NOT NULL,
  `severity` ENUM('Info', 'Warning', 'Critical') NOT NULL DEFAULT 'Info'
) ENGINE=InnoDB;

-- Seed Default Tenant & Production Domain
INSERT IGNORE INTO `tenants` (`id`, `subdomain`, `brand`, `institution_name`, `institution_address`, `institution_phone`, `institution_email`, `saas_plan`, `license_expiry`, `branches_json`)
VALUES (
  'tenant-1',
  'payroll.technoevident.tech',
  'TaleemPro',
  'Techno Evident',
  '14-2-418, Mehdipatnam Educational Corridor, Hyderabad, Telangana 500028',
  '+91 40 2354 8810',
  'payroll@technoevident.tech',
  'Premium',
  '2027-03-31',
  '["Main Campus","North Wing","City Center"]'
);

-- Default Authority Users (SHA-256 hashes for Supreme@2026, Nazim@2026, Admin@2026, Manager@2026; rotate immediately after first login)
INSERT IGNORE INTO `users` (`id`, `tenant_id`, `username`, `display_name`, `role`, `password_hash`, `branch`) VALUES
('usr-supreme', 'tenant-1', 'supreme', 'Techno Evident Supreme Admin', 'vendor', 'ad26fc0808efa4cc2f0dd1e110ccd2d235dc0d0d5653a129acdf94d47a74347e', 'All Branches'),
('usr-nazim', 'tenant-1', 'nazim', 'Maulana Rashid Ahmed (Nazim)', 'super_admin', '926243d36cd46bd562925bdd2c541a8724d4f3bd25f9b77e855201582cd5fed7', 'Main Campus'),
('usr-payroll', 'tenant-1', 'payroll_admin', 'Farhana Begum (Payroll Admin)', 'admin', 'a36aef5a11c4073fbe60314fc9df530a9d5f986533594d1f5190742ff9e0e408', 'Main Campus'),
('usr-hr', 'tenant-1', 'hr_manager', 'Tariq Mahmood (HR Manager)', 'manager', 'f3cdf766bd8256fded84ed1590ab9bbc192ee1e930bd86b450905dfa09d31105', 'North Wing');


-- Default Shifts
INSERT IGNORE INTO `shifts` (`id`, `tenant_id`, `name`, `code`, `start_time`, `end_time`, `grace_minutes`, `break_minutes`, `half_day_hours`, `full_day_hours`, `branch`) VALUES
('shift-morning', 'tenant-1', 'Morning Academic Shift', 'MRN-01', '08:30', '15:30', 10, 30, 3.50, 7.00, 'Main Campus'),
('shift-admin', 'tenant-1', 'General Administrative Shift', 'ADM-01', '09:30', '17:30', 15, 45, 4.00, 8.00, 'Main Campus'),
('shift-evening', 'tenant-1', 'Evening Coaching & Hifz Shift', 'EVE-02', '14:00', '20:30', 10, 30, 3.50, 6.50, 'North Wing');

-- Sample Biometric Devices
INSERT IGNORE INTO `biometric_devices` (`id`, `tenant_id`, `device_name`, `serial_number`, `brand`, `model`, `branch`, `location`, `push_token`, `status`, `total_punches_synced`) VALUES
('dev-1', 'tenant-1', 'Main Gate Attendance Terminal', 'ESSL-X990-2601', 'eSSL', 'X990 Pro', 'Main Campus', 'Admin Block Entrance', 'te_bio_essl_8f42a9c1', 'Online', 1482),
('dev-2', 'tenant-1', 'North Wing Faculty Desk', 'ZKT-K40P-8812', 'ZKTeco', 'K40 Pro Cloud', 'North Wing', 'Faculty Lounge', 'te_bio_zkt_3b19d7e4', 'Online', 914),
('dev-3', 'tenant-1', 'City Center Face Terminal', 'HIK-341AM-409', 'Hikvision', 'DS-K1T341AM', 'City Center', 'Reception Desk', 'te_bio_hik_7c05e2a9', 'Offline', 428);

-- Sample Staff Directory (Login at /login with EMP-1001 + Mobile 9849010001 or EMP-1002 + 9849010002)
INSERT IGNORE INTO `employees` (`id`, `tenant_id`, `employee_id`, `name`, `guardian_name`, `gender`, `phone`, `email`, `department`, `designation`, `branch`, `shift_id`, `monthly_salary`, `biometric_id`, `bank_name`, `account_no`, `ifsc`, `pan`, `uan`, `academic_year`, `status`, `joined_date`) VALUES
('emp-1', 'tenant-1', 'EMP-1001', 'Dr. Tariq Mahmood', 'Haji Abdul Mahmood', 'Male', '9849010001', 'tariq.mahmood@technoevident.tech', 'Administration', 'Principal & Academic Dean', 'Main Campus', 'shift-morning', 68000.00, '101', 'State Bank of India', '30981145001', 'SBIN0004321', 'ABCPM4821K', '100984512301', '2026-2027', 'Active', '2022-06-01'),
('emp-2', 'tenant-1', 'EMP-1002', 'Prof. Ayesha Siddiqua', 'Syed Kareemuddin', 'Female', '9849010002', 'ayesha.siddiqua@technoevident.tech', 'Computer Science', 'Senior Lecturer', 'Main Campus', 'shift-morning', 42000.00, '102', 'HDFC Bank', '501002398412', 'HDFC0001290', 'BTRPS8192M', '100984512302', '2026-2027', 'Active', '2023-01-15'),
('emp-3', 'tenant-1', 'EMP-1003', 'Mufti Salman Qasmi', 'Maulana Yusuf Qasmi', 'Male', '9849010003', 'salman.qasmi@technoevident.tech', 'Islamic Studies', 'Head of Theology', 'Main Campus', 'shift-morning', 38000.00, '103', 'Union Bank of India', '449001000283', 'UBIN0544901', 'CLMPQ2291R', '100984512303', '2026-2027', 'Active', '2021-08-10'),
('emp-4', 'tenant-1', 'EMP-1004', 'Zaid Bin Harith', 'Harith Al-Ansari', 'Male', '9849010004', 'zaid.harith@technoevident.tech', 'IT & Operations', 'Systems & Biometric Coordinator', 'North Wing', 'shift-admin', 32000.00, '104', 'ICICI Bank', '004901554820', 'ICIC0000049', 'DFGPH7743L', '100984512304', '2026-2027', 'Active', '2024-02-01'),
('emp-5', 'tenant-1', 'EMP-1005', 'Farhana Begum', 'Mohammed Ismail', 'Female', '9849010005', 'farhana.begum@technoevident.tech', 'Accounts', 'Senior Accounts Officer', 'Main Campus', 'shift-admin', 36000.00, '105', 'State Bank of India', '30981145992', 'SBIN0004321', 'EKLFB5510P', '100984512305', '2026-2027', 'Active', '2022-11-01');
