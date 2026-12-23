# CableDesk — local mobile-friendly demo

Open http://localhost:5173 on this computer while the server is running.
To restart, double-click `Start CableDesk.cmd` or run `node server.mjs`.
Open http://localhost:5173/login. The first registration creates the workspace owner; after that registration is closed and login is required for the dashboard and customer-data JSON.
Registration also asks a security question. If the password is forgotten, use **Forgot password?** on the sign-in page: enter the owner email, answer that security question, then choose a new password. Resetting signs every session out.
Authentication uses local SQLite with scrypt password hashing and HttpOnly, SameSite=Strict session cookies. Login attempts and reset attempts are rate-limited and authentication requests are same-origin checked.
If the security question is forgotten too, double-click `Reset Password.cmd` in the CableDesk folder (or run `node scripts/reset-password.mjs`). It sets a new email, password and security question directly, so it needs no old password — it works because it runs on this computer.
This is local sign-in, not multi-user hosting. Customer records are stored in a server-side SQLite database (`private/store.sqlite`) on this computer, so every signed-in session on this PC sees the same list; the browser only keeps an offline copy for when the server is unreachable. Losing private/account data or not keeping backups can lock you out. Set `AUTH_SECURE_COOKIE=1` when the app is served over HTTPS in a future private deployment.


## Imported data
- 280 records, **Sheet1 only**, from `NOV 2026.xlsx`.
- Original Excel is read-only; no app operation writes to it.
- Source SHA256: `70aced3b29a1a275b08c5cfafdf95b560e88c0d1c22303c979dbb83306f76ee0`.
- H = DATE and I = Column1 are ambiguous, and some dates conflict. Original values, including DIS/COMP, are preserved in each customer's details. Start/end dates and payment/activation remain unconfirmed until you set them.
- G/1, G/2 etc. display as Gali no. 1, Gali no. 2. Other address codes are preserved exactly.

## Demo features
Lane grouping, name/box/mobile search, filters, Paid/Unpaid and Active/Deactive dropdowns, custom renewal dates with automatic duration calculation, customer editing/addition, activity history, server-side saving through the local API, Excel/PDF import and Excel/PDF/JSON export.

## Import / Export
- **Import** accepts Excel `.xlsx` and text-table `.pdf` files up to 10 MB. Legacy `.xls` files must first be saved as `.xlsx`.
- Sheet selection (defaults to Sheet1), header row selection, column mapping and a preview appear before confirmation. Only the selected sheet is committed.
- Name, box number and address are required. Duplicate box numbers (ignoring spaces/case) are skipped, never overwritten. Invalid rows are listed and skipped. Maximum 10,000 rows per import.
- Confirmed start/end dates must be mapped explicitly and use YYYY-MM-DD or Indian DD/MM/YYYY. Original DATE/Column1 values are preserved as notes, not guessed dates.
- PDF parsing supports separate table columns with Name and Box No / New Box No headers, repeated on each page. Scanned/image PDFs, password-protected PDFs, rotated/complex layouts and wrapped cells may not work; use Excel for reliable import. Check the preview carefully.
- **Export** offers Excel `.xlsx`, PDF `.pdf`, and a JSON backup, with either all customers or current filtered results.
- Excel and PDF include customer fields, dates/status and original H/I/J values. JSON also preserves activity history. No customer data is uploaded: parsing and downloads happen in the browser with locally served libraries.

Renew never assumes payment is Paid or the box is Active. Set those explicitly. Select a start date and duration to calculate end date, or enter any custom start/end dates.

Selecting **Unpaid** opens an amount popup (INR, positive amount, up to two decimal places). Cancel leaves the previous status unchanged. The amount appears below the payment dropdown; click it to edit the total outstanding balance. Customer/renewal forms support the same popup. Marking Paid clears the current outstanding amount to zero and retains earlier amounts in activity history. Outstanding amounts are saved with the record and included in Excel/PDF/JSON exports; Excel/PDF imports recognise an optional `Unpaid Amount` column.

## How data flows
- On first run the server copies the read-only Excel import (`public/data.json`) into its database; from then on `GET /api/customers` is the single source of truth and the frontend renders from it.
- Every change (edit, payment, status, import) is pushed to `PUT /api/customers` as a precise diff of only the changed records, so two windows never overwrite each other's work.
- If the server is unreachable, the app shows the last copy this device confirmed and sends the pending changes as soon as it is back; if there is no copy at all it falls back to the original import file.
- The browser keeps an offline copy only. Clearing browser data no longer loses changes that reached the server.

## Important limitations
- This is an operator record-keeping demo, not an integration with GTPL. It cannot switch real boxes on/off.
- Customer data is stored in Supabase (`public.customers` + `public.meta`) when `.env` has `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; otherwise it stays in local SQLite (`private/store.sqlite`). The browser keeps an offline copy; back up with Export as JSON.
- Login/auth is OFF for now: no registration, no login page, no local `auth.sqlite` and no Supabase Auth. The workspace opens directly. Set `CABLEDESK_AUTH=on` to restore first-owner registration, sessions and password recovery before any public deployment.
- Browser reminders require notification permission and the app to be open. Due boxes are also shown inside the app. Closed-app, WhatsApp or SMS alerts need a backend and messaging integration.
- The server binds to 127.0.0.1, so the link only works on this PC. The interface adapts to mobile sizes, but a private authenticated deployment is needed for phone access.
- `public/data.json` and `.env` are gitignored: the import copy contains actual customer personal information and `.env` holds the Supabase secret key. Keep them on your machine only; Render reads customer data from Supabase.

## Supabase (customer data in the cloud)
- `.env` (gitignored, server only) needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Never put the service role key in browser code or share it.
- Run `supabase/migrations/0001_init.sql` once in Supabase Dashboard → SQL Editor. It creates `public.customers`, `public.meta`, indexes, triggers and enables RLS (no policies: only service_role can access).
- Verify with `node scripts/supabase-check.mjs`; on first server start the read-only Excel import (`public/data.json`) seeds the empty Supabase table automatically (280 records). The source Excel file is never touched.
- Auth is disabled by default (`CABLEDESK_AUTH=off`); no local `auth.sqlite` is created. `CABLEDESK_AUTH=on` restores local owner login. Set `CABLEDESK_STORE=sqlite` to force local-only customer storage (also used by the test suite, which sets `CABLEDESK_AUTH=on`).

## Deploy on Render
- `render.yaml` is a Render Blueprint: Node 22, `npm install --omit=dev`, `node server.mjs`, health check `/api/health`.
- Push this folder to GitHub, then Render Dashboard → New → Blueprint → connect the repo. Fill in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (and `ALLOWED_HOSTS` only if attaching a custom domain). `.env` is gitignored, so secrets are never committed.
- Render injects `PORT` and `RENDER_EXTERNAL_HOSTNAME`; the server binds `0.0.0.0`, validates Host/Origin against the Render hostname, and serves `/api/health`. Customer data lives in Supabase, so Render's ephemeral disk is fine.
- Auth is off as requested: anyone with the URL can view and edit customer records. Set `CABLEDESK_AUTH=on` before sharing the public link. Render's free plan sleeps after ~15 minutes of inactivity (first request takes ~30–60 seconds to wake).

## Checks
`python import_excel.py` imports only Sheet1, verifies the Excel hash did not change, and refreshes the read-only data copy.
`node --test` runs the date, reminder, import, authentication, password-recovery, server-store and customer-API checks, including `test/recovery-tool.test.js`, which runs `scripts/reset-password.mjs` end to end and confirms wrong input never changes the account.
`node scripts/build-file-tools.mjs` rebuilds the locally bundled Excel/PDF tools after dependency updates.
`node scripts/ui-check.mjs` checks the dashboard import, lane counts, mobile/tablet layout, custom-date renewal, payment status persistence and reminders in Edge.
`node scripts/transfer-check.mjs` checks Excel/PDF/JSON exports, 280-record PDF/Excel roundtrips, duplicate protection, new imports, saved-state reload and scanned-PDF warnings in Edge.
`node scripts/payment-check.mjs` checks the unpaid popup, amount validation, cancel rollback, balance editing, Paid clearing, nested forms and reload persistence.
`node scripts/sidebar-check.mjs` checks that the drawer keeps the profile visible and stays usable from 320px to 1440px.
`node scripts/auth-check.mjs` checks first-owner setup, dashboard guard, login/logout, error handling, password recovery, same-origin protection and mobile layout.
`node scripts/api-driven-check.mjs` checks that the dashboard reads the list from `/api/customers`, that an edit survives a full localStorage wipe and that a second session sees the same data.
The browser checks start their own temporary server with a temporary database, so they never touch your real login or customer data.
