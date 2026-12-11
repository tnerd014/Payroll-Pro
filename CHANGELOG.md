# Changelog

All notable changes to **Payroll Pro** (Windows Desktop & Android) are documented in this file.

---

## [1.2.0] - 2026-12-11

### Added
- **Native Android In-App APK Downloader & Installer:** Updates now download directly inside the Android app with live progress (`%`, MB, speed, ETA), Cancel/Retry controls, APK integrity validation, and automatic hand-off to Android's native Package Installer via `FileProvider` (eliminating stuck mobile browser downloads).
- **Payroll Officer Settings Access (Desktop, Mobile & Android):** Payroll Officers can now access and manage Company & Branding, Tax & Variables, Excel Sync, Email Delivery, and WhatsApp settings (including Settings shortcuts in Email & WhatsApp Payslip modals), while **Audit Trail** and **Reset System** remain strictly Admin-only.
- **Project Changelog (`CHANGELOG.md`):** Added structured release notes tracking across Desktop and Android updates.

### Fixed
- **Instant Sync for Contributions & Absence Log:** Fixed a Realtime self-echo race condition where newly saved bulk contributions or absence logs could briefly disappear until a force reload. Saves now persist immediately to local storage and Supabase (`0ms` direct upsert) with pending-local merge protection.
- **Windows Installer Upgrade Fix (`Payroll Pro cannot be closed`):**
  - Excluded Android/iOS `@capacitor` build files from the Windows Desktop Electron package (preventing Windows' 260-character `MAX_PATH` error during upgrades and shrinking the installer size).
  - Added a custom NSIS pre-install cleanup hook (`build/installer.nsh`) that automatically closes lingering `Payroll Pro.exe` processes and cleans legacy long `@capacitor` paths (`\\?\`) so existing installations upgrade cleanly without manual uninstalling.
  - Updated **Restart to Update** in Electron (`electron/main.cjs`) to destroy windows and exit cleanly via `app.exit(0)`.

---

## [1.1.10] - 2026-12-11
- Added native Android in-app APK downloader & installer (`MainActivity.java`, `AppUpdateBanner.tsx`).
- Fixed Windows NSIS upgrade error by excluding `@capacitor` files and adding `build/installer.nsh`.

## [1.1.9] - 2026-12-11
- Fixed Contributions & Absence Log Realtime overwrite race condition with immediate cloud upserts and merge guards.
- Granted Payroll Officer role access to Settings (excluding Audit Trail and Reset System) across Desktop and Android.

## [1.1.8] - 2026-12-09
- Responsive desktop layout, native `titleBarOverlay`, and live download telemetry in the updater banner.

## [1.1.7] - 2026-12-08
- Multi-connection range downloader with SHA-512 verification and maximum NSIS compression.
- Desktop biometric origin guard and 4-digit PIN cloud sync preservation.
