## NedAccess Frontend

Modern React frontend for NedAccess. Built with Vite, React, TypeScript, MUI, @tanstack/react-query, react-hook-form, and zustand. Aligns to app-wide contracts (auth, KYC, applications, documents) and theming rules.

### Quick Start

- Install: `yarn install`
- Dev: `yarn dev`
- Build: `yarn build`

Environment:
- VITE_API_BASE_URL (defaults to `/api` behind Nginx proxy)

## Architecture

### Core Libraries
- React + TypeScript
- MUI 5 (theme tokens in `src/theme.ts`)
- React Router (`src/app/router.tsx`)
- React Query (data fetching + caching)
- React Hook Form (form state)
- Zustand (`src/app/auth.tsx` — auth/session + helpers)

### Project Structure (high-level)
- `src/app/` — router, providers, auth guards
- `src/components/` — shared UI (header, field renderer, stepper)
- `src/components/agent/` — agent widgets
- `src/hooks/` — KYC hooks
- `src/lib/` — API client, date utils, logger
- `src/pages/` — page components (user, admin, agent)
- `src/theme.ts` — theme + tokens (gradients, header palette)

## Theming & Responsive Rules

- Mobile-first; use MUI responsive props `{ xs, sm, md }`
- No fixed pixel widths/heights; prefer flex/grid; use `maxWidth` with breakpoints
- Use gradient tokens from `theme.ts` (e.g., `t.palette.gradients.primary`)
- Header tokens: `palette.header.{bg, tabIndicator, tabText}`

## Authentication

- Cookie-first (httpOnly) sessions set by backend; optional Bearer for tooling
- Guards:
  - `RequireAuth` — logged-in user
  - `RequireAdmin` — role includes `admin`
  - `RequireAgent` — role includes `agent` (excludes admin)
- Logout: `POST /auth/logout` (clears cookie); client redirects to `/login`

## Navigation & Layout

- `src/components/AppHeader.tsx` — top nav; tabs vary by role (user/agent/admin)
- `src/components/ProtectedLayout.tsx` — standard page chrome for authed areas
- Routing in `src/app/router.tsx`

## API Client

- `src/lib/api.ts` provides typed wrappers around Axios instance configured with `VITE_API_BASE_URL`, cookie credentials, and logging interceptors.

Key groups:
- Auth: login/register/logout/me
- Products: list, fetch product form
- Applications: create, list, answers, sections, state, documents, submit
- KYC: upload docs, session lifecycle, result, profile, status
- Admin: applications, forms, lookups, notifications, reports, downloads, AWS creds
- Agent: clients, applications, forms, KYC helpers (agent-scoped)

## User Flows

### Dashboard (`/dashboard`)
- Shows KYC status, profile snippet, and submitted application summary
- If verified, displays a success prompt to apply for products

### Products & Application Creation
- Products list: `ProductsPage`
- KYC gate: if not verified or profile incomplete, route to `/kyc`
- Duplicate prevention:
  - Attempt `POST /applications` with productKey
  - On `409 draft_exists_for_product`, show modal and link to existing draft

### Application Editing (`/applications/:applicationId/form`)
- Fetch filtered form for the application: `GET /forms/by-application/:id`
- Stepper UI: `StepProgress` shows sections; render active section only
- Save scalar answers: `PATCH /applications/:id/answers`
- Save repeater/group: `PUT /applications/:id/section/:sectionKey`
- Combined state: `GET /applications/:id/state`
- Submit: `POST /applications/:id/submit`

### Documents Vault (`/vault`)
- User documents overview (KYC + application). Clean page-level background; themed cards only

### KYC (`/kyc`)
- KYC flow + additional profile details (after PASSED)
- Success view restored; additional profile form matches app aesthetic
- No animated background on KYC page (per requirements)

## Agent Portal

### Agent Dashboard (`/agent`)
- Manage onboarded clients and agent applications
- Create agent application via dialog (clientId + productId)

### Agent Application Edit (`/agent/applications/:id`)
- Load: `GET /agent-applications/:id` → returns `json_schema` + `answers`
- Render using `FieldRenderer` and stepper UI across sections
- Save: `PUT /agent-applications/:id { answers }` (replace-all semantics)
- Submit: `PUT /agent-applications/:id { status: 'SUBMITTED' }`

Note: Agent schemas are served from `agent_form_definitions` and may differ from user product forms. Keep backend definitions in sync for parity.

## Admin Portal

Routes under `/admin` (guarded by `RequireAdmin`):
- Submitted list, application full view (answers, sections, docs, KYC)
- Status update actions (Review / Approve / Reject)
- Notifications UI and reports

Admin endpoints (backend):
- Applications: `GET /admin/applications/submitted`, `GET /admin/applications/:id/full`, `POST /admin/applications/:id/status`
- Forms: `POST /admin/forms/:product/upsert`, `POST /admin/forms/:product/activate`
- Lookups: `POST /admin/lookups/:category`
- KYC reviews: `GET /admin/kyc/reviews`, `POST /admin/kyc/reviews/:sessionId`
- Risk: `POST /admin/risk/events`
- Notifications: `POST /admin/notifications`, `POST /admin/notifications/bulk`, `GET /admin/notifications`, `GET /admin/notifications/:id/deliveries`
- Downloads: `POST /admin/downloads/application-document`, `POST /admin/downloads/kyc-document` (client opens `GET /downloads/:token`)

## Forms & Rendering

### FieldRenderer (`src/components/FieldRenderer.tsx`)
- Supported types: `text`, `alphanumeric`, `numeric`, `boolean`, `dropdown`, `date`, `signature`, and `group`
- Conditional visibility: `visibleWhen`
- Conditional required: `requiredWhen`
- Dropdown options via `LookupsApi` category

### Stepper
- `src/components/StepProgress.tsx` — compact, responsive header stepper (used in user and agent application editors)

## Error Handling & UX

- Centralized Axios interceptor logs; 401/403 redirect to `/login`
- Inline field feedback and toasts mapped from standard HTTP codes (see backend rules)

## Dates & Formatting

- `src/lib/date.ts` → `formatDateDMY`, `formatDateTimeDMY` (dd/MM/yyyy)

## Commands

- `yarn dev` — start Vite dev server
- `yarn build` — typecheck and build production bundle

## Notes & Conventions

- Prefer minimal diffs when sending form updates (PATCH answers, PUT section)
- Never upload binaries directly to application docs without `/uploads` or `/uploads/presign`
- Hide/disable actions the user is not allowed to perform (owner/role checks)
- Respect feature flags in responses (e.g., analysis `mode`)


