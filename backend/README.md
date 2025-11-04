## NedAccess API

Backend API for KYC, dynamic forms, document analysis, and application processing. This README covers local setup, environment, scripts, DB, routes, docs, and integration guidance.

### Tech stack
- Node.js 20+, TypeScript, Express 5
- TypeORM 0.3.x with MSSQL (two DataSources: `ops`, `logs`)
- Swagger UI at `/docs` (OpenAPI 3.0)
- AWS Textract/Rekognition/S3 (optional)

### Prerequisites
- Node.js 20+
- Yarn (Berry) via Corepack. Recommended:
  - `corepack enable`
  - Yarn version is pinned in `package.json` (`"packageManager": "yarn@4.x"`)
- Microsoft SQL Server (locally or remote) with two databases:
  - `verifytoday` (ops)
  - `verifytoday_logs` (logs)

### Quick start (local)
- Install deps: `yarn install`
- Create `.env` (see Environment)
- Run dev server: `yarn dev`
- Build and start: `yarn build` then `yarn start`
- API docs: open `http://localhost:3000/docs` (dev only)
- Health: `GET /healthz` and readiness `GET /readyz`

---

## Environment
Environment is validated in `src/config/env.ts`. Required minimum for local dev:

```bash
# Server
PORT=3000
NODE_ENV=development

# OPS DB (application data)
OPS_DB_HOST=localhost
OPS_DB_PORT=1433
OPS_DB_USER=sa
OPS_DB_PASS=YourStrong!Passw0rd
OPS_DB_NAME=verifytoday

# LOGS DB (analytics/audit)
LOGS_DB_HOST=localhost
LOGS_DB_PORT=1433
LOGS_DB_USER=sa
LOGS_DB_PASS=YourStrong!Passw0rd
LOGS_DB_NAME=verifytoday_logs

# Auth
JWT_SECRET=please_set_a_long_random_secret
JWT_ACCESS_EXPIRES_IN=15m

# URLs / CORS
FRONTEND_ORIGIN=http://localhost:3000
BACKEND_URL=http://localhost:3000

# Storage
STORAGE_ROOT=storage

# Optional AWS (Textract/Rekognition/S3)
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_TEXTRACT_S3_BUCKET=
USE_TEXTRACT_QUERIES=false
DELETE_SOURCE_AFTER_ANALYSIS=false
```

Other useful vars (see `src/config/env.ts` for defaults and full list):
- Email: `EMAIL_PROVIDER`, `SENDGRID_API_KEY`, `EMAIL_FROM_ADDRESS`, SMTP settings
- KYC: `KYC_MAX_ATTEMPTS_PER_DAY`, `FACE_MATCH_THRESHOLD`, `LIVENESS_MODE`, `BYPASS_LIVELINESS`
- Integrations: `INTEGRATION_TOKENS` (JSON), Keycloak vars for PayToday SSO
- Downloads/certificates: `DOWNLOAD_SIGNING_SECRET`, `PUBLIC_VERIFY_URL`

---

## Running and building
- Dev: `yarn dev` (ts-node-dev, hot reload, logs, Swagger at `/docs`)
- Build: `yarn build` → outputs to `dist/`
- Start: `yarn start` (runs `dist/server.js`)

Server binds to `HOST` env if set, otherwise:
- **Production** (`NODE_ENV=production`): `0.0.0.0` (accessible externally)
- **Development**: `127.0.0.1` (localhost only, for security)
Default port from `PORT` (default: 3000).

Health endpoints:
- `GET /healthz` — process liveness
- `GET /readyz` — verifies DB connectivity to both data sources

---

## Database
Two MSSQL connections are used:
- Ops DataSource (primary app data) — see `src/config/typeorm.ops*`
- Logs DataSource (analytics/audit) — see `src/config/typeorm.logs.ts`

TypeORM config for CLI lives in `typeorm.config.ts` (ops). MSSQL encryption is enabled with `trustServerCertificate: true`.

Migrations:
- Run ops migrations: `yarn migrate:ops`
- Run logs migrations: `yarn migrate:logs`
- You can also use TypeORM CLI (ops target):
  - `yarn migration:generate src/migrations/ops/<Name>`
  - `yarn migration:run`
  - `yarn migration:revert`

Data seeding and utilities:
- `yarn seed:lookups` — load dropdown values
- `yarn load:all` — load product schemas and dropdowns
- `yarn verify:data` — verify loaded data

If you are migrating SQL from MySQL, see `MSSQL_MIGRATION_RULES.md` and `MYSQL_TO_SQLSERVER_MIGRATION.md` for query and schema differences adopted in this codebase.

---

## Security and middleware
- Helmet, CORS with allowlist in dev and `FRONTEND_ORIGIN` in prod (`src/app.ts`)
- Rate limiting enabled globally
- Cookies parsed; auth cookie (`accessToken`) supported alongside Bearer header
- Request logging includes user id (if available)

---

## API and routes
Routes are composed in `src/routes`. A non-exhaustive list of key endpoints:

Auth and profile
- `POST /auth/login` — login and set cookie or return JWT
- `GET /profile`, `PUT /profile` — fetch/update cell phone and KYC answers

Forms and applications
- `GET /forms/:productKey` — fetch dynamic schema
- `POST /applications` — create application
- `PATCH /applications/:id/answers` — upsert scalar answers
- `PUT /applications/:id/section/:sectionKey` — save section payloads
- `POST /applications/:id/submit` — submit application

KYC workflow
- `POST /kyc/sessions` — create session
- `POST /kyc/sessions/:id/attach` — attach `selfie|id_front|id_back|id_hold`
- `POST /kyc/sessions/:id/run` — run verification
- `GET /kyc/sessions/:id/result` — read result

Documents
- `POST /uploads` — upload file (multipart)
- `POST /applications/:id/documents` — register to application
- Analyze: `POST /applications/:id/payslip/analyze`, `.../bank-statement/analyze`, `.../address-proof/analyze`

OpenAPI/Swagger
- Dev-only docs: `GET /docs` (served from `src/docs/openapi.ts`)

Developer utilities
- `GET /__app_routes` — list mounted routes (dev only)
- `GET /lookups/__ping` — quick ping (dev only)

Error contracts your frontend should handle
- 401/403 auth errors
- 422 `profile_incomplete` with `missing: string[]`
- 409 `id_already_linked`
- 400 `invalid_body`, 500 `*_failed`

---

## Storage and downloads
- Files are stored under `STORAGE_ROOT` (default `storage/`).
- Download links and certificate verification use signed URLs with `DOWNLOAD_SIGNING_SECRET` and `PUBLIC_VERIFY_URL`.

---

## Email
Email templates live under `src/services` (`*.hbs`). Configure via SendGrid or SMTP env vars. Helpers exist to preview templates locally:
- `yarn test:emails` — render previews to `test-outputs/`
- `yarn test:emails:send` — send via configured provider
- `yarn test:agent-kyc-email` — agent-specific KYC email flow

---

## Scripts (selected)
From `package.json`:
- Dev/build/run: `yarn dev`, `yarn build`, `yarn start`
- DB: `yarn migrate:ops`, `yarn migrate:logs`, `yarn schema:sync`, `yarn schema:drop`
- Data: `yarn seed:lookups`, `yarn load:all`, `yarn verify:data`
- KYC utilities: `yarn run:kyc:local`, `yarn hash:kyc:certs`, `yarn rerender:kyc:certs`, `yarn clear:computed`
- Tests and tools: `yarn test`, various `yarn test:*` scripts

Use Yarn Berry commands exclusively (no npm/npx). In CI, prefer:
- `corepack enable`
- `corepack yarn install --immutable`
- `corepack yarn build`

---

## Postman collection
- Import `NedAccess.postman_collection.json` and set `{{baseUrl}}` (e.g., `http://localhost:3000`).
- Authenticate via `/auth/login` to set cookie, or set `{{accessToken}}` for Bearer.

---

## Troubleshooting
- MSSQL connection: ensure ports open (1433), SQL auth enabled, and env names match.
- CORS blocked in dev: check console logs from CORS debug and ensure `FRONTEND_ORIGIN` or allowed list includes your origin.
- TypeORM CLI uses `typeorm.config.ts` (ops). For logs DB migrations, use the provided `yarn migrate:logs` script.
- File uploads over limit: adjust `FILE_MAX_MB` and ensure reverse proxy body size matches.

---

## Contributing
- Follow TypeScript style in repo. Run `yarn build` before commits affecting types.
- Keep `yarn.lock` authoritative; do not commit `package-lock.json`.

