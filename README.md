# Testbook Creator Portal

A modern, responsive web portal for Testbook content creators, consisting of:
1. **Content & Video Submission Portal** ([`index.html`](index.html) + [`Code.gs`](Code.gs)) — Multi-entry content submission with canonical duplicate link detection and direct resumable Google Drive video uploads.
2. **Creator Partner Dashboard** ([`dashboard/`](dashboard/) + [`dashboard/backend/Code.gs`](dashboard/backend/Code.gs)) — Email OTP authentication, 7-day sliding sessions, real-time gross sales & commission analytics, coupon leaderboard, and activity logs.

---

## Repository Structure

```text
.
├── index.html                        # Content Submission Portal (Vercel root)
├── Code.gs                           # Submission Google Apps Script backend
├── dashboard/                        # Creator Partner Dashboard (Vercel /dashboard)
│   ├── index.html                    # Dashboard UI & Login
│   ├── config.js                     # Dashboard Web App URL config
│   ├── assets/
│   │   ├── css/                      # Modular stylesheets
│   │   └── js/                       # Modular JS (auth, api, cache, table, analytics, sidebar)
│   └── backend/
│       └── Code.gs                   # Dashboard Google Apps Script backend
├── scripts/
│   └── send_nov_summary.gs           # Standalone monthly summary email script
├── .gitignore                        # Excludes credentials, .env*, local caches
├── .vercelignore                     # Excludes *.gs, backend/, scripts/, scratch files from Vercel
└── README.md                         # Project & setup documentation
```

---

## 1. Content Submission Setup (`Code.gs` + `index.html`)

### Google Sheet & Drive Setup
1. Open or create a Google Sheet for submissions.
2. Create a Google Drive folder for uploaded videos and copy its Folder ID (`https://drive.google.com/drive/folders/<FOLDER_ID>`).
3. Open **Extensions → Apps Script**, paste [`Code.gs`](Code.gs), and set `CONFIG` at the top:
   - `SPREADSHEET_ID`: Leave `""` if the script is bound to the sheet, or paste the Sheet ID.
   - `SHEET_NAME`: `"Submissions"` (auto-created with headers on first run).
   - `DRIVE_FOLDER_ID`: Paste your Google Drive Folder ID.
4. Run `authorizePermissions()` once in Apps Script and approve permissions.
5. Deploy via **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
6. Paste the deployed Web App URL into `getTargetEndpoint()` inside [`index.html`](index.html).

### `Submissions` Sheet Columns (Auto-created)
| Timestamp | Submission ID | Coupon Code | Product Type | Content Type | Duration | Video / Post Date | Content Link | Uploaded File Link | Status |
|---|---|---|---|---|---|---|---|---|---|

---

## 2. Creator Dashboard Setup (`dashboard/backend/Code.gs` + `dashboard/`)

### Google Sheet Tabs
Open **Extensions → Apps Script** in your Dashboard Google Sheet and paste [`dashboard/backend/Code.gs`](dashboard/backend/Code.gs).

Run these setup functions **once** from the Apps Script editor:
- `setupCreatorsTab()` — Creates the `Creators` tab with required headers.
- `setupConfigTab()` — Creates the `Config` tab with default settings.
- `consolidateCreatorsTab()` *(optional)* — Merges duplicate rows for the same creator email.

#### Tab Schemas
1. **`Creators`** (Master creator profiles):
   - Columns: `Email`, `Creator Name`, `Coupon Codes` (comma-separated), `Commission %`, `Deal Type` (`Commission` or `Fixed+Commission`), `Status` (`Active`), `Using Telegram?`, `Telegram Username`, `Telegram Mobile`.
2. **`CouponData`** *(Optional fallback lookup)*:
   - Used if a creator is not in `Creators`: `Name`, `Email`, `Coupon Code`, `Status` (Col D), `Deal Type` (Col E), `Commission %`.
3. **`Revenue`** (Transactions):
   - Matched dynamically by header name: `Date`, `Coupon Code`, `Amount` / `Gross`, `Transaction Count` / `Orders`, and optional `Commission`.
   - Commission is calculated on **Gross Sales**: `(Gross × Commission %) / 100` (unless a pre-calculated `Commission` cell is provided).
4. **`Config`** (Runtime settings — see table below).
5. **`ActivityLogs`**, **`ErrorLogs`**, and **`Sessions` (Hidden)**:
   - Auto-created on demand. `Sessions` stores 7-day sliding login tokens and is automatically hidden.

---

## 3. Apps Script Properties & `Config` Sheet Reference

This project does **not** use `.env` files. All backend configuration is read by `getProp_(key)` in [`dashboard/backend/Code.gs`](dashboard/backend/Code.gs) in the following priority order:
1. **`Config` sheet tab** (if the key exists and has a non-empty value),
2. **Apps Script → Project Settings → Script Properties** (fallback).

| Key | Default / Prod Value | Description |
|---|---|---|
| `ENV_MODE` | `production` | `production` \| `dev` \| `maintenance` |
| `DEV_MODE` | `false` | Legacy toggle (ignored when `ENV_MODE` is set) |
| `DEV_DEFAULT_OTP` | *(blank)* | Optional fixed OTP for `dev`/`maintenance` testing only (ignored in `production`) |
| `ADMIN_EMAILS` | *(comma-separated)* | Admin emails allowed to log in without a `Creators` row and use `ADMIN_REDIRECT_EMAIL` in `prod`/`maint`/`dev` |
| `MAINTENANCE_ALLOWED_EMAILS` | *(comma-separated)* | Emails allowed during `maintenance` mode (also acts as admin list) |
| `ADMIN_REDIRECT_EMAIL` | *(blank)* | Optional creator email to view when an admin logs in (in `prod`, OTP is emailed to the admin's own address) |
| `MAINTENANCE_MESSAGE` | `The Creator Dashboard is currently under maintenance...` | Message shown to non-admin users in `maintenance` mode |
| `OTP_SENDER_EMAIL` | *(blank)* | Optional verified Gmail "Send mail as" alias for OTP emails |
| `CREATORS_SHEET_NAME` | `Creators` | Tab name for Creators |
| `COUPON_SHEET_NAME` | `CouponData` | Tab name for CouponData |
| `REVENUE_SHEET_NAME` | `Revenue` | Tab name for Revenue |
| `ACTIVITY_LOG_SHEET_NAME` | `ActivityLogs` | Tab name for ActivityLogs |
| `SESSIONS_SHEET_NAME` | `Sessions` | Tab name for hidden Sessions store |
| `AUDIT_LOG_SPREADSHEET_ID` | *(blank)* | Optional separate Google Spreadsheet ID for `ActivityLogs` and `ErrorLogs` |
| `SPREADSHEET_ID` | *(Script Properties only)* | Required in Script Properties only if the script is standalone (not bound to the Google Sheet) |

---

## 4. Deploy Dashboard & Host on Vercel

1. **Deploy Dashboard Apps Script:**
   - In Apps Script: **Deploy → New deployment → Web app** (`Execute as: Me`, `Who has access: Anyone`).
   - Copy the Web App URL into [`dashboard/config.js`](dashboard/config.js):
     ```javascript
     window.TEMP_DASHBOARD_CONFIG = {
       WEB_APP_URL: "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
     };
     ```
   - Whenever you update `Code.gs`, deploy via **Deploy → Manage deployments → Edit → New version**.
2. **Deploy Frontend to Vercel:**
   - Connect your GitHub repository to Vercel (static root deployment).
   - [`.vercelignore`](.vercelignore) automatically keeps Apps Script files (`*.gs`), `dashboard/backend/`, `scripts/`, and scratch files out of the public build.

---

## 5. Sheet Protection & Operations Notes

- **Locking Tabs Safely:** If you protect `Config`, `ActivityLogs`, or `Sessions` in Google Sheets (**Data → Protect sheets and ranges**), ensure the **Google account that deployed the Web App (`Execute as: Me`)** retains edit permission on `ActivityLogs` and `Sessions` — otherwise writes to those logs/sessions will fail silently.
- **Cache Invalidation:** `onEdit(e)` automatically clears cached `Config`, `Creators`, and `Revenue` data whenever you edit data tabs (while ignoring `ActivityLogs`, `ErrorLogs`, and `Sessions` writes). You can also run `clearAllPortalCache()` or `debugEnvConfig()` in Apps Script for diagnostics.
