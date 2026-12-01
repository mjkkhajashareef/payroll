# Techno StaffPay — Biometric Attendance, Shift & Payroll ERP
## Hostinger & AWS Production Deployment Guide (`payroll.taleempro.com` / `te.edsof.com`)

Engineered by **Techno Evident Pvt. Ltd.**
Designed by **Mufti Khaja Shareef Naqshbandi (COO, Techno Evident Pvt. Ltd.)**

---

### 1. Server Requirements
- **PHP:** 8.2+ with `pdo_mysql`, `json`, `mbstring`, `openssl`
- **Database:** MySQL 8.0+ (UTF8MB4 / InnoDB) — automatic JSON fallback included in `config/db.php`
- **Web Server:** Apache 2.4+ (`mod_rewrite`, `mod_headers`) or Nginx + PHP-FPM
- **Frontend Build:** Node.js 20+ (`npm run build` outputs static bundle into `dist/`)

---

### 2. Deploying on Hostinger (Shared / Cloud Hosting)
1. Upload the built `dist/` files (from `npm run build`) to `public_html/`.
2. Upload `/hostinger-aws-php-package/api/`, `/hostinger-aws-php-package/config/`, and `/hostinger-aws-php-package/.htaccess` into `public_html/`.
3. In Hostinger **hPanel → Databases → MySQL Databases**, create a database and user.
4. Import `/hostinger-aws-php-package/schema.sql` via phpMyAdmin.
5. Set environment variables (`DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`) in Hostinger or `.htaccess` `SetEnv`.
6. Force SSL (HTTPS) in Hostinger SSL panel.

---

### 3. Deploying on AWS (EC2 + Amazon RDS MySQL 8)
1. Provision Amazon RDS (MySQL 8.0) and import `schema.sql`:
   ```bash
   mysql -h <rds-endpoint> -u admin -p < schema.sql
   ```
2. On EC2 (Ubuntu 24.04 + Apache2 or Nginx + Node 22):
   - Either serve the Node.js full-stack server (`npm run build && NODE_ENV=production node server.ts` behind Nginx reverse proxy on port 443 with Certbot SSL), OR serve `dist/` + `/hostinger-aws-php-package/` via Apache + PHP-FPM.

---

### 4. Universal Biometric Device Cloud Webhook Setup
Configure any cloud-capable biometric device (**eSSL, ZKTeco ADMS, Matrix, Realtime, BioMax, Hikvision**) to push punches to:
- **Endpoint:** `https://payroll.taleempro.com/api/biometric_push.php`
- **Header:** `X-Device-Token: <Device Push Token from Biometric Registry>`
- **Method:** `POST` (`application/json`)
- **Payload:**
  ```json
  {
    "serialNumber": "ESSL-X990-2601",
    "biometricId": "101",
    "timestamp": "2026-11-22T08:32:00"
  }
  ```

---

### 5. Initial Seeded Credentials (Rotate Immediately After First Login)
- **Authorities Portal (`/user`):**
  - Supreme Vendor Admin: `supreme` / `Supreme@2026`
  - Client Super Admin (Nazim): `nazim` / `Nazim@2026`
  - Payroll Admin: `payroll_admin` / `Admin@2026`
  - HR Manager: `hr_manager` / `Manager@2026`
- **Employee Self-Service Portal (`/login`):**
  - Sample Employee: `EMP-1001` / Mobile `9849010001` (or PIN `1001`)
  - Sample Lecturer: `EMP-1002` / Mobile `9849010002` (or PIN `1002`)

---

### 6. OWASP Cyber Security Hardening Checklist
- 5-attempt Brute-Force Login Lockout (15-minute cooldown)
- Bcrypt / Scrypt salted password hashing
- 30-minute idle session auto-logout (`SESSION_IDLE_EXPIRED`)
- CSV Formula Injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r` prefix escaping)
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Options -Indexes`, strict CSP
- Immutable `security_audit_logs` trail
