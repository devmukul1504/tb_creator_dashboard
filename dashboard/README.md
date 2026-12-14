# Temporary Creator Dashboard (No Onboarding)

Full-featured Creator Dashboard (`dashboard/` parity) with **Email OTP login only** and **onboarding completely skipped**.

## Folder Structure
- `index.html` + `assets/` — Exact same UI & features as `dashboard/` (KPIs, Chart.js analytics, Copy Coupon, All Coupons modal, My Profile modal, date/month/coupon/search filters, pagination, Export CSV, mobile menu, sidebar navigation to `../` Submit Content), minus `onboarding.js`.
- `config.js` — Set your deployed Google Apps Script `WEB_APP_URL` here.
- `backend/Code.gs` — Standalone Google Apps Script backend using `Creators` and `Revenue` only.

---

## Step 1: Google Sheet & Apps Script Setup

1. Open your Google Sheet (or create a new Apps Script project and set `CONFIG.SPREADSHEET_ID` in `backend/Code.gs`).
2. Paste `temp-dashboard/backend/Code.gs` into the Apps Script editor (`Code.gs`).
3. In the Apps Script editor toolbar:
   - Run **`syncCreatorsFromCouponData`** once — this uses **`CouponData`** as the primary source of truth (filtering `Status = Active` and `Deal Type = Commission` / `Fixed + Commission`), deduplicates emails with comma-separated `Coupon Codes`, and syncs them cleanly into the **`Creators`** tab for fast runtime queries.
   - *(Optional)* Run **`setupCreatorsSyncTrigger`** once to auto-sync `CouponData → Creators` every 15 minutes.
4. Make sure your sheet also has:
   - **`CouponData`** (source of truth for creators & coupons)
   - **`Revenue`** (source of truth for transactions matched by `Coupon Code`)

---

## Script Properties Supported (`Project Settings → Script Properties`)

`Code.gs` reads these Script Properties automatically:
- **`SPREADSHEET_ID`** — Your Google Sheet ID (required if Apps Script is standalone).
- **`CREATORS_SHEET_NAME`** — Defaults to `Creators`.
- **`TRANSACTIONS_SHEET_NAME`** — Defaults to `Revenue`.
- **`OTP_SENDER_EMAIL`** — Optional `replyTo` email on OTP emails.
- **`ENV_MODE`** — Set to `dev` (or `development`) to allow logging into any creator account using `DEV_DEFAULT_OTP`. Set to `prod` in production.
- **`DEV_DEFAULT_OTP`** — Fixed OTP accepted when `ENV_MODE` is `dev`.

### `Creators` Tab Columns
`Email`, `Creator Name`, `Coupon Codes`, `Commission %`, `Deal Type`, `Status`

- Set `Status` to `Active` (or leave blank) to allow login; set `Inactive` / `Disabled` / `Blocked` to block login.
- Set `Deal Type` to `Commission` (default) or `Fixed`.
- `Coupon Codes` supports comma-separated codes (e.g., `CODE10, CODE20`).

---

## Step 2: Deploy Web App & Connect Frontend

1. In Apps Script: **Deploy → New deployment → Web app**
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
2. Copy the deployed `/exec` URL.
3. Paste it into `temp-dashboard/config.js`:
   ```js
   window.TEMP_DASHBOARD_CONFIG = {
     WEB_APP_URL: "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
   };
   ```

---

## Step 3: Use as `dashboard/` Subfolder with Root `index.html`

Root `index.html` links to `dashboard/` and loads sidebar assets from `dashboard/assets/...`.
To deploy this temporary version alongside root `index.html`:
1. Back up or rename your current `dashboard/` folder.
2. Rename/copy `temp-dashboard/` to `dashboard/`.
3. Later, when your onboarding updates are ready, swap your updated `dashboard/` folder back in.
