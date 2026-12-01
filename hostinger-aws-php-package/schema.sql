-- Techno StaffPay — Biometric Attendance, Shift & Payroll ERP
-- MySQL 8.0+ Production Schema (UTF8MB4 / InnoDB)
-- Engineered by Techno Evident Pvt. Ltd.

CREATE DATABASE IF NOT EXISTS `techno_staffpay` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `techno_staffpay`;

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
  `license_status` ENUM('Active', 'Expiring Soon', 'Suspended') NOT NULL DEFAULT 'Active',
  `geofence_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `geofence_lat` DECIMAL(10,6) NOT NULL DEFAULT 17.385044,
  `geofence_lng` DECIMAL(10,6) NOT NULL DEFAULT 78.486671,
  `geofence_radius_m` INT NOT NULL DEFAULT 250,
  `pf_percent` DECIMAL(5,2) NOT NULL DEFAULT 12.00,
  `esic_percent` DECIMAL(5,2) NOT NULL DEFAULT 0.75,
  `esic_ceiling` INT NOT NULL DEFAULT 21000,
  `pt_amount` INT NOT NULL DEFAULT 200,
  `tds_percent` DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  `late_fine_per_min` DECIMAL(8,2) NOT NULL DEFAULT 4.00,
  `overtime_multiplier` DECIMAL(4,2) NOT NULL DEFAULT 1.50,
  `working_days_month` INT NOT NULL DEFAULT 26,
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
  `employee_id` VARCHAR(40) NOT NULL UNIQUE,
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
  INDEX `idx_bio_id` (`biometric_id`),
  FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `biometric_devices` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `device_name` VARCHAR(150) NOT NULL,
  `serial_number` VARCHAR(80) NOT NULL UNIQUE,
  `brand` ENUM('eSSL', 'ZKTeco', 'Matrix', 'Realtime', 'BioMax', 'Hikvision', 'Generic') NOT NULL,
  `model` VARCHAR(80),
  `branch` VARCHAR(100) NOT NULL,
  `location` VARCHAR(120),
  `push_token` VARCHAR(120) NOT NULL,
  `last_sync_at` DATETIME NULL,
  `status` ENUM('Online', 'Offline') NOT NULL DEFAULT 'Online',
  `total_punches_synced` INT NOT NULL DEFAULT 0,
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
  `working_minutes` INT NOT NULL DEFAULT 0,
  `late_minutes` INT NOT NULL DEFAULT 0,
  `overtime_minutes` INT NOT NULL DEFAULT 0,
  `status` ENUM('Present', 'Late', 'Half Day', 'Absent', 'On Leave') NOT NULL DEFAULT 'Present',
  `source` ENUM('Manual', 'Biometric USB', 'Biometric Cloud', 'GPS Mobile') NOT NULL DEFAULT 'Manual',
  `device_serial` VARCHAR(80) NULL,
  `gps_lat` DECIMAL(10,6) NULL,
  `gps_lng` DECIMAL(10,6) NULL,
  UNIQUE KEY `uq_emp_date` (`employee_id`, `attendance_date`),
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
  `month` CHAR(7) NOT NULL UNIQUE,
  `academic_year` VARCHAR(20) NOT NULL,
  `status` ENUM('Draft', 'Reviewed', 'Approved') NOT NULL DEFAULT 'Draft',
  `generated_by` VARCHAR(80) NOT NULL,
  `approved_by` VARCHAR(80) NULL,
  `total_gross` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `total_deductions` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `total_net_payable` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `generated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payroll_items` (
  `id` VARCHAR(36) PRIMARY KEY,
  `payroll_run_id` VARCHAR(36) NOT NULL,
  `employee_id` VARCHAR(40) NOT NULL,
  `present_days` DECIMAL(5,2) NOT NULL,
  `absent_days` DECIMAL(5,2) NOT NULL,
  `leave_days` DECIMAL(5,2) NOT NULL,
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

-- Seed Default Tenant & Supreme / Nazim Accounts
INSERT IGNORE INTO `tenants` (`id`, `subdomain`, `brand`, `institution_name`, `institution_email`, `saas_plan`, `license_expiry`)
VALUES ('tenant-1', 'payroll.taleempro.com', 'TaleemPro', 'Al-Noor International Academy & Trust', 'payroll@taleempro.com', 'Premium', '2027-03-31');

-- Default Bcrypt hashes for Supreme@2026 and Nazim@2026 (rotate immediately after first login)
INSERT IGNORE INTO `users` (`id`, `tenant_id`, `username`, `display_name`, `role`, `password_hash`, `branch`) VALUES
('usr-supreme', 'tenant-1', 'supreme', 'Techno Evident Supreme Admin', 'vendor', '$2y$10$wN7gZJm9g2m7N8J2j7H2O.J3H1o6Y7V8v9m0N1o2P3q4R5s6T7u8W', 'All Branches'),
('usr-nazim', 'tenant-1', 'nazim', 'Client Super Admin (Nazim)', 'super_admin', '$2y$10$wN7gZJm9g2m7N8J2j7H2O.J3H1o6Y7V8v9m0N1o2P3q4R5s6T7u8W', 'Main Campus');
