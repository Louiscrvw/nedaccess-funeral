# Document Upload Security – NedAccess

A consolidated review of every security control in the document upload pipeline, based on the current code in `backend/` and `frontend/`. Findings include both implemented controls and gaps.

---

## 1. Authentication & Authorization

Every upload endpoint sits behind `requireAuth` (cookie/JWT session), and several add role/ownership checks on top.

| Endpoint | Auth | Extra checks |
|---|---|---|
| `POST /uploads` | `requireAuth` | – |
| `POST /uploads/presign` | `requireAuth` | – |
| `POST /applications/:id/documents` | `requireAuth` | Temp blob must belong to user, or user must be `agent`/`admin`/`ops` (`backend/src/routes/documents.ts` lines 60–73) |
| `POST /kyc/documents` | `requireAuth` | User-scoped temp blob lookup (`backend/src/routes/kyc.ts` 277–278) |
| `POST /agents/kyc/upload` | `requireAuth` + `requireRole('agent','admin','ops')` | `backend/src/routes/agent-kyc.ts` line 329 |
| `GET /agents/kyc/temp-uploads/:tempId/view` | Same as above | Agent must match client's `onboarded_by_agent_id` (`agent-kyc.ts` 941–976) |
| `GET /kyc/documents/:id/content` | `requireAuth` | Owner check (`kyc.ts` 124) |
| `GET /applications/:id/documents/:docId/content` | `requireAuth` | Owner / creating agent / admin / ops (`kyc.ts` 180–207) |

---

## 2. File Type Validation (MIME + Magic Bytes)

Allow-list of types is enforced server-side by reading the file's actual magic bytes — extensions alone are never trusted.

```ts
// backend/src/utils/fileValidation.ts (lines 7–17)
export const ALLOWED_MIME_TYPES = [
  // Images (for ID documents, selfies)
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  // Documents
  'application/pdf',
] as const;
```

`validateFileType()` (`backend/src/utils/fileValidation.ts` 58–136) requires:
- Claimed MIME on the allow-list
- `fileTypeFromBuffer` (magic bytes) matches the allow-list
- Claimed vs detected MIME match (with `image/jpg` ↔ `image/jpeg` aliasing)
- Extension/MIME mismatch raises a warning (not a hard fail)

A second, stricter validator for the OCR/Textract pipeline is in `backend/src/utils/fileFormatValidator.ts` (lines 11–59, 118–177). It defines explicit JPEG/PNG/PDF/HEIC byte signatures and a `BLOCKED_EXTENSIONS` list (executables, scripts, archives, etc.). HEIC/HEIF is intentionally rejected for Textract even when MIME matches.

Per-endpoint allow-lists tighten further:
- `POST /kyc/documents` (`backend/src/routes/kyc.ts` 293–344) – images only.
- `POST /agents/kyc/upload` (`backend/src/routes/agent-kyc.ts` 335–468) – JPEG, PNG, PDF only (no HEIC).

---

## 3. File Size Limits

Multiple defense layers cap upload size:

| Layer | Limit | Source |
|---|---|---|
| Multer `limits.fileSize` | `env.FILE_MAX_MB * 1024 * 1024` (default **10 MB**) | `backend/src/routes/uploads.ts` 26–28 |
| `validateUploadSecurity` | **10 MB** hard-coded | `backend/src/utils/fileFormatValidator.ts` 220–239 |
| Agent KYC base64 path | **10 MB** | `backend/src/routes/agent-kyc.ts` 373–381 |
| Express `json` / `urlencoded` body | **50 MB** | `backend/src/app.ts` 178–180 |
| Nginx `client_max_body_size` | **50M** | `frontend/nginx-frontend.conf` 19–20 |

---

## 4. Multer Configuration

```ts
// backend/src/routes/uploads.ts (lines 26–30)
const upload = multer({
  dest: uploadDir,
  limits: { fileSize: env.FILE_MAX_MB * 1024 * 1024 },
  storage: multer.memoryStorage() // Store in memory for direct DB insert
});
```

- Files held in **memory only** — they are validated and inserted straight into the database, never written to a disk path an attacker could probe.
- Filtering happens after load via the dedicated validators (no weak `fileFilter` shortcut).

---

## 5. Filename Sanitization & Path-Traversal Defense

`validateFilename()` (`backend/src/routes/uploads.ts` 51–75 and `backend/src/utils/filenameSanitizer.ts` 117–182) blocks:
- `..`, `/`, `\`, null bytes, control characters
- Lengths > 255
- Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`)

`sanitizeFilename()` (`filenameSanitizer.ts` 23–77) strips path segments, normalizes Unicode, and is reused for safe `Content-Disposition` headers in `backend/src/services/documentDownloadService.ts` 40–52.

Local file paths use `secureJoin()` (`backend/src/services/paths.ts` 35–39) which resolves against a root and throws on traversal.

---

## 6. Content Scanning (Polyglots, Embedded Code, Executables)

`scanFileContent()` in `backend/src/utils/contentScanner.ts` 271–335 inspects the raw bytes for:

- **Executable magic numbers** – PE/ELF/Mach-O/etc. → marked **dangerous**
- **Script patterns** in non-binary files (e.g. `<script>`, shell snippets)
- **PDF-specific risks** via `scanPdfContent`: `/JavaScript`, `/JS`, `/Launch`, `/URI`, `/EmbeddedFile`, etc., with heuristics to reduce false positives on scanned PDFs
- **Polyglot / ZIP signatures** → warnings; combined with other findings escalate to dangerous

Wired into:
- `backend/src/routes/uploads.ts` 127–128
- `backend/src/routes/documents.ts` 162–163
- `backend/src/routes/kyc.ts` 346–347
- `backend/src/routes/agent-kyc.ts` 470–471

---

## 7. Rate Limiting

| Scope | Limit | Location |
|---|---|---|
| Global API | 300 req/min/IP | `backend/src/app.ts` 150–176 |
| `POST /uploads` | 40 req/min | `backend/src/routes/uploads.ts` 34–35 |
| `POST /applications/:id/documents` | 30 req/min | `backend/src/routes/documents.ts` 31–32 |
| KYC run flow | 10 req/min | `backend/src/routes/kyc.ts` 246 |
| Integration API (per API key) | 100 / 15 min | `backend/src/routes/integrations.ts` 35–38 |
| Integration document downloads | 100 / 15 min | `backend/src/routes/integrations.ts` 43–47 |

The integration limiter keys on API key name (or IP) – `backend/src/middleware/rateLimit.ts` 26–31.

---

## 8. CSRF Protection

`backend/src/middleware/csrf.ts` 39–60 applies CSRF to state-changing requests, but **skips** when the request authenticates with:
- API key, or
- `Authorization: Bearer …`, or
- `accessToken` cookie, or
- `mobile_kyc_access` cookie

Frontend still attaches the CSRF cookie for uploads (`frontend/src/lib/api.ts` 831–840). Browser-cookie users effectively rely on session auth + SameSite cookies rather than CSRF tokens for upload routes.

`conditionalCsrfProtection` is wired globally after `cookieParser` (`backend/src/app.ts` 183–184).

---

## 9. Encryption

- **In transit:** TLS terminated at nginx; HSTS enabled (`frontend/nginx-frontend.conf` line 13).
- **At rest – application-level path encryption:** Optional **AES-256-GCM** for stored file paths via `backend/src/services/paths.ts` 7–33 when `FILE_PATH_ENC_KEY` is set.
- **At rest – blobs:** `temporary_uploads`, `application_documents`, and `kyc_documents` rely on database/host-level encryption.

---

## 10. Storage & Lifecycle

- **Primary user upload:** binary stored in `temporary_uploads` (SQL Server) with **24-hour expiry** at insert time (`backend/src/queries/tempUploads.ts` 19–22).
- **Agent KYC uploads:** stored as `kyc_documents` with `doc_key: 'temp_upload'` (`backend/src/routes/agent-kyc.ts` 568–578).
- **Confirmed documents:** moved to `application_documents` / `kyc_documents` with `file_content` blob (and optional encrypted `file_path`).
- **S3:** used only by the Textract pipeline (`backend/src/services/s3Lifecycle.ts`), not the browser-facing upload path.

Short-lived temp storage limits the blast radius of an accepted-but-unconfirmed upload.

---

## 11. Signed Download Tokens

Downloads of documents use HMAC-SHA256 signed tokens in place of session cookies:

- Token contents: `kind`, `id`, `exp`, optional `disp`, `fn`, `req`, `ak` – `backend/src/services/documentDownloadService.ts` 283–401
- `GET /downloads/:token` decodes base64url, verifies HMAC and expiry, then streams – `backend/src/routes/downloads.ts` 20–111
- Signing key: `downloadSigningSecret` → falls back to `signingSecret` → fallback `'changeme'` (gap – see §15)

For authenticated content endpoints, `getDocument()` enforces ownership (`documentDownloadService.ts` 73–112).

---

## 12. Response Hardening on Document Streaming

When documents stream back, response headers include:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- Sanitized `Content-Disposition` filenames

(`backend/src/services/documentDownloadService.ts` 210–216)

Helmet sets baseline security headers globally in `backend/src/app.ts` 29–60.

---

## 13. Schema & Idempotency Validation

- **Zod schemas** validate every register/upload body:
  - `backend/src/routes/documents.ts` 22–29
  - `backend/src/routes/kyc.ts` 252–260
  - `backend/src/routes/agent-kyc.ts` 321–327
- **Per-document form rules** (`accept` MIME list, `maxSizeMB`) honored at register time – `documents.ts` 210–216.
- **`Idempotency-Key` header** support to defeat replays / double-submits – `backend/src/middleware/idempotency.ts`, used in `documents.ts` 32 and `kyc.ts` 251.
- **Live-capture enforcement:** `ALLOW_ID_UPLOADS` flag can force live capture for ID docs – `kyc.ts` 267–270.

---

## 14. Audit Logging

Every meaningful event – success, validation failure, dangerous content, and access – writes an audit row:

| Event family | Source |
|---|---|
| `upload.filename_validation_failed`, `upload.filetype_validation_failed`, `upload.dangerous_content_detected`, `upload.success` | `backend/src/routes/uploads.ts` 60–207 |
| `document.register.*` | `backend/src/routes/documents.ts` 106–184, 304–312 |
| `kyc.document.*` | `backend/src/routes/kyc.ts` 325–368 |
| `agent.kyc.upload*` | `backend/src/routes/agent-kyc.ts` 415–599 |
| `agent.client.view_temp_upload` | `backend/src/routes/agent-kyc.ts` 979–990 |
| Integration downloads | `backend/src/routes/integrations.ts` 1178–1190 |

Download-side helpers live in `backend/src/services/documentAuditLog.ts`.

---

## 15. Known Gaps & Risks

These are real items in the codebase worth tracking:

1. **No active anti-virus.** `backend/src/services/av.ts` 50–80 is a TODO stub; the AV call in `backend/src/routes/uploads.ts` 166–168 is **commented out**. `ENABLE_AV_SCAN` / `CLAMAV_*` env vars exist (`backend/src/config/env.ts` 46–49) but nothing wires them up.
2. **`validateUpload` middleware not attached.** `backend/src/middleware/uploadValidation.ts` is imported in `uploads.ts` but never used; the 10 MB hard cap inside it is dead code. If `FILE_MAX_MB` were ever raised above 10, behavior would diverge.
3. **`/uploads/presign` is a placeholder.** It returns `{ bucket, key }` with **no real signed URL or expiry** (`backend/src/routes/uploads.ts` 225–230). Currently safe because S3 IAM is required, but misleading.
4. **Legacy register paths skip re-validation.** In `POST /applications/:id/documents`, the validation block only runs when `tempId` is supplied; the `filePath` / `s3` branches trust the caller (`backend/src/routes/documents.ts`).
5. **Signing secret default.** `documentDownloadService.ts` 327 / 379 falls back to `'changeme'` when neither `downloadSigningSecret` nor `signingSecret` is set in env.
6. **HEIC inconsistency.** Accepted into temp storage via `/uploads`, then rejected for Textract on application registration – intentional, but worth surfacing in UX.
7. **`ENABLE_STRICT_VALIDATION` is non-functional.** Declared in `backend/src/config/env.ts` line 44 but never read elsewhere.
8. **Multer `dest` is ineffective.** `dest: uploadDir` is set alongside `memoryStorage()`; multer uses storage, so `dest` is dead config (cosmetic).

---

## Key File Index

| Area | Path |
|---|---|
| Multipart upload route | `backend/src/routes/uploads.ts` |
| App document register | `backend/src/routes/documents.ts` |
| User KYC docs | `backend/src/routes/kyc.ts` |
| Agent KYC upload / preview | `backend/src/routes/agent-kyc.ts` |
| MIME + magic-byte validator | `backend/src/utils/fileValidation.ts` |
| Textract validator + blocked extensions | `backend/src/utils/fileFormatValidator.ts` |
| Content heuristics (executables, scripts, PDF) | `backend/src/utils/contentScanner.ts` |
| Filename sanitizer | `backend/src/utils/filenameSanitizer.ts` |
| Optional upload middleware (unused) | `backend/src/middleware/uploadValidation.ts` |
| Auth / CSRF | `backend/src/middleware/auth.ts`, `backend/src/middleware/csrf.ts` |
| Temp blob queries (24h expiry) | `backend/src/queries/tempUploads.ts` |
| Signed downloads | `backend/src/routes/downloads.ts`, `backend/src/services/documentDownloadService.ts` |
| AV stub | `backend/src/services/av.ts` |
| Env limits / AV flags | `backend/src/config/env.ts` |
| Express + global rate limit + Helmet | `backend/src/app.ts` |
| Frontend upload client | `frontend/src/lib/api.ts` |
| Nginx body size / TLS | `frontend/nginx-frontend.conf` |
