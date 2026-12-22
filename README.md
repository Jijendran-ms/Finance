# Senthur Murugan Finance — Login Update

This is the original Finance project updated with a local UI foundation. It is not a production lending system. Customer, loan and dashboard records use the connected MySQL database. Collections and due schedules remain illustrative and are not connected to live payment records. The Express backend includes local single-account authentication.

## Local development (Windows PowerShell or Linux shell)

Install a compatible Node.js version (tested using Node 24.22.3 and npm 11.21.3).

### Connect MySQL

Install and start MySQL locally, create the database named in `backend/.env` (the example uses `sm_finance`), and set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` there. The MySQL user needs access to that database. For a local MySQL server, use `DB_SSL=false`; the backend defaults to TLS off and permits RSA key retrieval only for loopback hosts (`localhost`, `127.0.0.1`, `::1`). For a hosted MySQL server that requires TLS, set `DB_SSL=true` and provide its CA certificate using `DB_SSL_CA` (path relative to `backend/`, or an absolute path). TLS certificate verification remains enabled.

`backend/.env.example` shows the expected settings. Keep the real `.env` private and never put database credentials in frontend variables. Create the database named in `DB_NAME` once. The migration runner uses the existing `DB_USER` and `DB_PASSWORD` to apply numbered SQL files in filename order before the backend listens. Run `backend/scripts/mysql-access.sql` as a MySQL administrator to grant that existing account the required data and schema privileges on `sm_finance`; the script does not create users or change passwords. Change the database name there if `DB_NAME` differs. Set `DB_MIGRATIONS_AUTO=true` in `backend/.env` (it defaults to enabled). To apply migrations manually, run `cd backend && npm run migrate` using the same configured account.

The runner records each filename and checksum in `schema_migrations`, serializes concurrent startup migrations with a MySQL advisory lock, and refuses to start if a migration fails or an already-applied SQL file has changed. Production deployments use the same startup migration flow: deploy the new numbered SQL file with the app, and the backend applies it before listening. The production `DB_USER` must have the schema grants listed in `backend/scripts/mysql-access.sql`. Add a new numbered migration for each schema change; do not edit files already recorded as applied. Migration `003_create_user_module_access.sql` gives existing staff all current workspace modules; admins can narrow their access in User management.

If the backend logs `ER_ACCESS_DENIED_ERROR`, MySQL rejected the configured user/password or its host grant. Open `backend/scripts/mysql-access.sql` in MySQL Workbench using an administrator connection, replace every `REPLACE_WITH_A_STRONG_PASSWORD` with the same new password, and execute it. Set that password as `DB_PASSWORD` in `backend/.env`, then restart the backend. The app login also requires the `users` table and the admin account; apply `002_create_users.sql` and `003_create_user_module_access.sql` if needed, then run `cd backend && node scripts/createAdmin.js`. The admin-only User management page supports creating and editing accounts with a status selector and module access checkboxes, plus deleting accounts. Admins can optionally reset a user's password inside the Edit form; passwords must be at least 8 characters and resetting signs that user out of existing sessions. Admins always have access to every module; Settings and User management remain admin-only. An admin cannot delete or deactivate their own account or the last active admin.

1. Extract this ZIP into a new folder and open the Finance folder in VS Code.
2. In the first terminal, run:
   ```sh
   cd backend
   npm ci
   npm start
   ```
3. In a second terminal opened at the Finance folder, run:
   ```sh
   cd frontend
   npm ci
   npm run dev
   ```
4. Open the URL printed by Vite (normally http://localhost:3500).
5. Sign in as Jijendran using the password supplied in the project request. Then open Settings and click Check connection. The Express health endpoint runs on port 5057.

The frontend defaults to same-origin /api. The Vite development proxy routes it to http://127.0.0.1:5057. Optional VITE_API_BASE_URL is documented in frontend/.env.example. Do not put credentials in VITE_ variables.

## Login update

- Frontend port: 3500 (strict port); LAN binding: 0.0.0.0. Use the host PC's LAN IP on other trusted devices.
- Backend port: 5057 (loopback only), accessed via the Vite proxy.
- Staff username: Jijendran. The configured password is represented by a salt and scrypt hash in backend/auth/local-account.json, not shipped as plaintext.
- Sign-in, sign-out, browser refresh session restoration, protected dashboard navigation and incorrect-password feedback.
- Random server-side session tokens, HttpOnly and SameSite=Strict cookies, eight-hour expiry and five attempts per 15 minutes. Because the development proxy connects via loopback, the attempt limit may be shared between LAN clients.
- Sessions and rate limits are in memory and reset when the backend restarts. This is a single-account demo. Bundled fictional data is visible in downloaded frontend code; never embed live records there.
- HTTP LAN traffic is unencrypted. Do not use real financial data or reuse this demo password elsewhere. Before production, change this password, use HTTPS (enable FINANCE_HTTPS=true for Secure cookies), implement database-backed accounts and authorization for all financial APIs and use a persistent session store.

## Implemented

- Navy/gold responsive dashboard, collapsible desktop sidebar and mobile navigation
- React Router links for ten modules
- Live customer and loan records, with dashboard totals calculated from MySQL data
- Search by customer, demo contact, loan number; product and status filters; linked directory views
- Customer creation and loan submission use authenticated MySQL API endpoints.
- Admins can assign staff access to Dashboard, Customers, Loan accounts, Collections, Gold loans, Due payments, Transactions, Expenses and Reports. Module permissions control navigation, page routes and connected customer/loan APIs. Settings and User management remain admin-only.
- The migration runner applies pending SQL schema changes before startup, using the configured database account.
- Reusable summary cards, search input, panel, button, badge, form field and table
- Axios API service and existing backend health endpoint check
- Expenses and reports route placeholders; transactions show demo payment history only
- Environment example, dependency lockfiles and demo data automated tests

## Verification

From frontend:
```sh
npm test
npm run lint
npm run build
```

All commands passed in the development workspace. Build output: approximately 102 KB gzipped JavaScript and 3 KB gzipped CSS. Browser smoke checks passed for desktop (1440px) and mobile (390px), including linked searches, due filters, gold loan preview, collections, settings health, sidebar and responsive page overflow. No uncaught browser JS errors were observed in these tests.

Do not copy a Windows node_modules folder onto Linux. Install from the included package locks on the target machine.

## Next phase

Implement persistent sessions, audit logging, backups, and module authorization for any future financial APIs before accepting real customer records. Confirm actual daily, weekly, monthly and gold-loan business rules before implementing financial calculations. Production deployment requires separate security review, testing and explicit approval. BrowserRouter requires SPA fallback in a future web server deployment.

No real data was accessed, no live database was created, and no production deployment was performed.
