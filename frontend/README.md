# NedAccess Frontend

React + TypeScript + Vite application for NedAccess. It implements customer onboarding, KYC, application workflows, and admin/agent portals. Built with MUI, React Router, TanStack Query, and Zustand.

### Tech stack
- React 19, TypeScript 5, Vite 7
- MUI 7 (system, data-grid), Emotion
- React Router 7
- TanStack Query 5
- Zustand for auth/session state
- Axios API client (cookie-first auth)

## Quick start

PowerShell (Windows):
```powershell
corepack enable
corepack yarn install
corepack yarn dev
```

Build and preview:
```powershell
corepack yarn build
corepack yarn preview
```

Run lint:
```powershell
corepack yarn lint
```

Notes:
- Package manager is Yarn (Berry) via Corepack. Do not use npm/npx.
- `yarn.lock` is authoritative. In CI use `corepack yarn install --immutable`.

## Environment

The API base URL is resolved in `src/lib/api.ts` as follows (priority order):
- `NEXT_PUBLIC_API_URL`
- `VITE_API_BASE_URL`
- `window.__API_URL__`
- default: `/api`

For local development you typically reverse-proxy the backend at `/api` or set `VITE_API_BASE_URL`.

Vite env file example (`.env.local`):
```bash
VITE_API_BASE_URL=http://localhost:3000
```

## Scripts

Defined in `package.json`:
- `dev`: Vite dev server
- `build`: Type-check and Vite build
- `preview`: Vite preview server
- `lint`: ESLint over the repo

Run scripts with Corepack Yarn, e.g. `corepack yarn dev`.

## Auth & Routing

- Cookie-first auth using `POST /auth/login` to set an httpOnly cookie. A Bearer token from `localStorage.accessToken` is attached if present (fallback).
- Unauthorized responses (401/403) trigger a hard redirect to `/login` and clear local storage.
- Guards in `src/app/auth.tsx`:
  - `RequireAuth`: protects authenticated areas
  - `RequireKyc`: requires latest passed KYC
  - `RequireAdmin`, `RequireAgent`: role-based route gates
- Router is configured in `src/app/router.tsx` with providers: MUI theme, TanStack Query, animation/loading contexts, and a simple route change logger.

## KYC (User-scoped)

Implemented via hooks and components under `src/components/kyc` and `src/hooks`.
- `useKycSession`: orchestrates the flow: session create → type set → uploads (validated) → attach → run → poll result. Handles 422 validation, 404 polling, attempt limits, and session expiry (409) recovery.
- `useKycStatus`: cached status check to gate flows.
- Uploads use `POST /uploads` first, then register with `POST /kyc/documents`. Attach with `POST /kyc/sessions/:id/attach`, run with `POST /kyc/sessions/:id/run`, poll with `GET /kyc/sessions/:id/result`.
- The app treats KYC as user-scoped and sets `kycStatus` in auth store when passing.

## Applications & Forms

Core APIs in `src/lib/api.ts`:
- Forms: `GET /forms/:productKey`
- Drafts: `GET /applications/drafts` or `GET /applications?status=DRAFT`
- Create: `POST /applications` (handles 409 duplicate → UI should route to existing draft)
- Update answers/sections: `PATCH /applications/:id/answers`, `PUT /applications/:id/section/:sectionKey`
- Documents: `POST /applications/:id/documents` (after `POST /uploads` or presign flow)
- Analysis: payslip/bank/address proof endpoints (see code for shapes and `mode`)
- Submit: `POST /applications/:id/submit`

Admin endpoints and agent flows are also wrapped in `src/lib/api.ts` under `AdminApi` and `AgentApi`.

## UI & Theming

- Central theme: `src/theme.ts`. Tokens include `palette.header`, `palette.gradients`, `palette.footer`, and `palette.paytoday` (brand aliases). Use `sx={(t) => ...}` or `useTheme()`.
- Applied in `src/app/router.tsx` via `ThemeProvider` + `CssBaseline`.
- Mobile-first: use responsive `sx` objects and MUI `Grid`/`Stack`. Avoid fixed pixel dimensions; prefer `width: '100%'`, responsive `maxWidth`, and flex layouts.
- Do not hard-code colors/gradients; reference tokens from the theme. Add new tokens by extending `declare module '@mui/material/styles'` and adding values in `createTheme`.

## Error handling

Standard mapping across UI:
- 401 unauthorized → redirect to login
- 403 forbidden → toast + hide/disable actions
- 404 not found → non-blocking retry for polling; otherwise show message
- 409 conflict → handle duplicates (e.g., application draft) by routing to existing resource
- 422 validation → surface `details` inline per field/document
- 429 rate limit → backoff/retry messaging

`src/lib/api.ts` centralizes Axios interceptors and logging.

## Project structure

High-level overview of `src/`:
- `app/`: router and auth guards
- `components/`: shared UI and domain components (kyc/, background/, admin/, etc.)
- `contexts/`: animation and global loading providers
- `hooks/`: custom hooks (`useApiWithLoading`, KYC hooks, signature hooks)
- `lib/`: API client, validation, logging, streaming, utilities
- `pages/`: route-level pages (user, admin, agent)
- `styles/`: global styles/animations
- `theme.ts`: MUI theme

## Development guidelines

- Package management: Corepack Yarn only. Use `corepack yarn <cmd>`; do not use npm/npx.
- API requests: keep minimal and idempotent; centralize error → toast + inline feedback. Prefer cookie auth.
- Forms: bind inputs to form schema; send minimal diffs to `PATCH /answers` and `PUT /section/:sectionKey`.
- KYC: follow user-scoped flow; gate application actions on latest PASSED KYC.
- Admin: hide admin routes for non-admin/ops users.

## Building for production

```powershell
corepack yarn install --immutable
corepack yarn build
```
Artifacts are emitted to `dist/`. Static assets live under `public/`.

## Docker (optional)

Project includes `docker/frontend/` for containerized runs. Ensure the backend API is reachable via the configured base URL (`/api` by default or `VITE_API_BASE_URL`).

## Troubleshooting

- Seeing 401/403 and immediate redirect? Ensure your backend sets httpOnly `accessToken` cookie on `POST /auth/login` and CORS credentials are enabled.
- CORS or cookie issues in dev: run frontend and backend on compatible origins and set `withCredentials: true` on the backend.
- KYC polling returns 404: this is expected until processing is complete. The UI continues polling for a short window.

## License

Private — internal use only.