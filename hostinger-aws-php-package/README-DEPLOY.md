# Techno StaffPay — Biometric Attendance, Shift & Payroll ERP
## Hostinger Production Deployment & Automated CI/CD Guide (`https://payroll.technoevident.tech`)

Engineered by **Techno Evident Pvt. Ltd.**  
Designed by **Mufti Khaja Shareef Naqshbandi (COO, Techno Evident Pvt. Ltd.)**

---

### 1. Live Hosting Environment
- **Live Domain:** `https://payroll.technoevident.tech`
- **Host:** Hostinger Shared Hosting (hPanel)
- **Server Path:** `/domains/technoevident.tech/public_html/payroll`
- **Database:** MySQL (`u295683133_staffpay`)
- **PHP Runtime:** PHP 8.2+ (`pdo_mysql`, `json`, `mbstring`, `openssl`)

---

### 2. Server-Side `.env` & Database Security
1. In Hostinger **hPanel → Databases → phpMyAdmin**, select database `u295683133_staffpay` and import `/hostinger-aws-php-package/schema.sql`.
2. Create `/domains/technoevident.tech/public_html/payroll/.env` directly on the server (never commit `.env` to GitHub):
   ```ini
   DB_HOST=localhost
   DB_NAME=u295683133_staffpay
   DB_USER=u295683133_staffpay_user
   DB_PASS=your_strong_database_password
   ```
3. `config/db.php` automatically parses `../.env` and loads credentials via `getenv()`. No real passwords are stored in the repository.

---

### 3. Automated GitHub Actions CI/CD (`mjkkhajashareef/payrull`)
Every push to `main` triggers `.github/workflows/deploy.yml`:
1. Installs frontend packages with `npm install --legacy-peer-deps`.
2. Builds production frontend (`npm run build` → `dist/`).
3. Bundles `dist/*`, `hostinger-aws-php-package/api`, `hostinger-aws-php-package/config`, and `hostinger-aws-php-package/.htaccess` into `deploy_ready/`.
4. Syncs `deploy_ready/` via FTP (`SamKirkland/FTP-Deploy-Action@v4.3.5`) to `/public_html/payroll/`, explicitly excluding `.env` and `data/**`.

**Required GitHub Repository Secrets:**
- `FTP_SERVER`
- `FTP_USERNAME`
- `FTP_PASSWORD`

---

### 4. Universal Biometric Device Cloud Webhook Setup
Configure any cloud-capable biometric device (**eSSL, ZKTeco ADMS, Matrix, Realtime, BioMax, Hikvision**) to push punches to:
- **Endpoint:** `https://payroll.technoevident.tech/api/biometric_push.php`
- **Header:** `X-Device-Token: <Device Push Token from Biometric Registry>`
- **Method:** `POST` (`application/json`)

---

### 5. Initial Seeded Credentials (Rotate Immediately After First Login)
- **Authorities Portal (`https://payroll.technoevident.tech/user`):**
  - Supreme Vendor Admin: `supreme` / `Supreme@2026`
  - Client Super Admin (Nazim): `nazim` / `Nazim@2026`
  - Payroll Admin: `payroll_admin` / `Admin@2026`
  - HR Manager: `hr_manager` / `Manager@2026`
- **Employee Self-Service Portal (`https://payroll.technoevident.tech/login`):**
  - Sample Employee: `EMP-1001` / Mobile `9849010001`
  - Sample Lecturer: `EMP-1002` / Mobile `9849010002`
