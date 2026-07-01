# Keycloak SSO Deep Link — Full Implementation Guide

**Purpose:** Complete technical reference for implementing the Keycloak deep-link SSO pattern.  
A user who is already authenticated in a mobile app (Keycloak session) taps a link and lands on a web portal already signed in — without re-entering credentials.

This document covers every layer: the design rationale, the backend endpoints, the database schema, the frontend handoff page, the security controls, environment configuration, and how to adapt this for a new application.

---

## Contents

1. [Design rationale and security principles](#1-design-rationale-and-security-principles)
2. [Full flow sequence](#2-full-flow-sequence)
3. [Dependencies](#3-dependencies)
4. [Environment variables](#4-environment-variables)
5. [Database — sso_codes table](#5-database--sso_codes-table)
6. [Backend — KeycloakSSOService](#6-backend--keycloaksssoservice)
7. [Backend — API routes](#7-backend--api-routes)
8. [Backend — rate limiter](#8-backend--rate-limiter)
9. [Backend — CSRF exemptions](#9-backend--csrf-exemptions)
10. [Backend — token cleanup job](#10-backend--token-cleanup-job)
11. [Frontend — /auth/sso handoff page](#11-frontend--authsso-handoff-page)
12. [Security controls summary](#12-security-controls-summary)
13. [User entity requirements](#13-user-entity-requirements)
14. [Adapting for a new application](#14-adapting-for-a-new-application)
15. [Testing without the mobile app](#15-testing-without-the-mobile-app)
16. [Error reference](#16-error-reference)

---

## 1. Design rationale and security principles

### The problem

A user is authenticated in a mobile app via Keycloak. They tap a link to a web portal. The portal has its own session model (httpOnly cookies). The user should not be forced to log in again.

### Why not just put the token in the URL?

Tokens in URLs appear in:
- Browser history
- Server access logs
- Referer headers sent to third parties

This makes URL-embedded tokens a serious security risk for a credential that is valid for 15+ minutes.

### The solution — two-step handoff with a short-lived code

```
Mobile App                     Backend                    Browser
    |                             |                           |
    | POST /api/auth/keycloak-sso |                           |
    | Authorization: Bearer <token>                           |
    | X-App-Key: <shared secret>  |                           |
    |────────────────────────────>|                           |
    |                             | 1. Validate X-App-Key     |
    |                             | 2. Verify token (JWKS)    |
    |                             | 3. Find/create user       |
    |                             | 4. INSERT sso_codes row   |
    |   { redirectUrl: "https://  |                           |
    |   portal.com/auth/sso?      |                           |
    |   code=<uuid>&              |                           |
    |   redirect=/events/123" }   |                           |
    |<────────────────────────────|                           |
    |                             |                           |
    | open redirectUrl ───────────────────────────────────── >|
    |                             |                           |
    |                             | POST /api/auth/keycloak-callback
    |                             | { code: "<uuid>" }        |
    |                             |<──────────────────────────|
    |                             | 5. SELECT + DELETE code   |
    |                             | 6. Check expiry (60s)     |
    |                             | 7. Issue JWT cookies      |
    |                             |──────────────────────────>|
    |                             |                           | redirect to /events/123
```

**Key security properties:**
- The Keycloak token travels only in an HTTP `Authorization` header — never in a URL
- The URL-embedded code is a 128-bit UUID, single-use, and expires in 60 seconds
- An `X-App-Key` shared secret prevents arbitrary callers from using the endpoint
- The redirect destination is validated against an allowlist — no open redirect

---

## 2. Full flow sequence

1. Mobile app obtains a fresh Keycloak access token (from its existing session)
2. App POSTs to `POST /api/auth/keycloak-sso`:
   - `Authorization: Bearer <keycloak_access_token>`
   - `X-App-Key: <shared secret>`
   - Body: `{ "redirect": "/events/123" }`
3. Backend validates the `X-App-Key`
4. Backend verifies the Keycloak token signature and issuer against the realm's public JWKS endpoint (no network call to Keycloak auth server — just public key verification)
5. Backend calls Keycloak's `/userinfo` endpoint to fetch `email`, `firstName`, `lastName`, `sub`
6. Backend looks up the local user by Keycloak `sub` ID, then by email, then auto-creates if not found
7. Backend inserts a UUID code into the `sso_codes` DB table with a 60-second expiry
8. Backend returns `{ redirectUrl: "https://portal.com/auth/sso?code=<uuid>&redirect=/events/123" }`
9. App opens `redirectUrl` in the device's default browser
10. Browser loads `/auth/sso` — a minimal Next.js page that shows "Signing you in…"
11. Page POSTs `{ code: "<uuid>" }` to `POST /api/auth/keycloak-callback`
12. Backend SELECTs and immediately DELETEs the code row (single-use), checks expiry
13. Backend issues `accessToken` and `refreshToken` as httpOnly cookies (identical to a normal login)
14. Frontend page detects success, refreshes auth context, redirects to `/events/123`

---

## 3. Dependencies

**Backend — npm package:**

```bash
npm install jose
```

`jose` is used for JWKS-based JWT verification. It fetches the realm's public keys from the Keycloak JWKS endpoint and caches them in memory with auto-refresh on key rotation. This is safer than `jsonwebtoken` for remote key verification because it handles key rotation transparently.

**All other dependencies** (`express`, `typeorm`, `bcrypt`, `jsonwebtoken`, `crypto`) are standard and already present in most Node.js backends.

---

## 4. Environment variables

Add these to your backend `.env`:

```bash
# Keycloak realm (already required for other Keycloak integration)
KEYCLOAK_BASE_URL=https://keycloak.your-domain.com
KEYCLOAK_REALM=YourRealm

# SSO App Key — shared secret the mobile app must send in X-App-Key header
# Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
KEYCLOAK_SSO_APP_KEY=<64-character-hex-string>
```

Add to your config object (`config.ts`):

```typescript
// Read from env
const KEYCLOAK_SSO_APP_KEY = process.env.KEYCLOAK_SSO_APP_KEY || '';

export const config = {
  // ... existing config ...

  sso: {
    appKey: KEYCLOAK_SSO_APP_KEY,
  },
};
```

**Rotating the key:** Generate a new hex string, update the env on the server, restart the backend. No code changes or redeployment needed. Notify the app developer immediately — the old key stops working the moment the backend restarts.

---

## 5. Database — sso_codes table

### TypeORM entity

```typescript
// src/entities/SSOCode.ts
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from "typeorm";

@Entity("sso_codes")
@Index(["code"], { unique: true })
@Index(["expiresAt"])
export class SSOCode {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "code", length: 36 })
  code!: string; // UUID

  @Column({ name: "user_id" })
  userId!: number;

  @Column({ name: "expires_at", type: "datetime2" })
  expiresAt!: Date;

  @CreateDateColumn({ name: "created_at" })
  createdAt!: Date;
}
```

Register it in your `DataSource` entities array:

```typescript
import { SSOCode } from "../entities/SSOCode";

export const AppDataSource = new DataSource({
  // ...
  entities: [...existingEntities, SSOCode],
});
```

### Migration (MSSQL)

```typescript
// src/migrations/<timestamp>-CreateSSOCodesTable.ts
import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateSSOCodesTable implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE [sso_codes] (
        [id]         int           NOT NULL IDENTITY(1,1),
        [code]       nvarchar(36)  NOT NULL,
        [user_id]    int           NOT NULL,
        [expires_at] datetime2     NOT NULL,
        [created_at] datetime2     NOT NULL DEFAULT GETDATE(),
        CONSTRAINT [PK_sso_codes] PRIMARY KEY ([id]),
        CONSTRAINT [UQ_sso_codes_code] UNIQUE ([code])
      )
    `);
    await queryRunner.query(
      `CREATE INDEX [IDX_sso_codes_expires_at] ON [sso_codes] ([expires_at])`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX [IDX_sso_codes_expires_at] ON [sso_codes]`);
    await queryRunner.query(`DROP TABLE [sso_codes]`);
  }
}
```

For PostgreSQL, replace `nvarchar(36)` with `varchar(36)`, `datetime2` with `timestamp`, and `IDENTITY(1,1)` with `SERIAL`.

Run the migration:

```bash
npm run migration:run
```

### Why the database and not in-memory?

An in-memory `Map` is wiped on every server restart. If the server restarts in the 60-second window between code issue and browser open, the code is lost and the user sees an error. The DB survives restarts and works across multiple backend instances. The overhead is negligible — a single row inserted and deleted per SSO attempt.

---

## 6. Backend — KeycloakSSOService

This service handles all SSO logic: token verification, user management, and code lifecycle.

```typescript
// src/services/KeycloakSSOService.ts
import { createRemoteJWKSet, jwtVerify } from 'jose';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { config } from '../config/config';
import { AppDataSource } from '../config/database';
import { User } from '../entities/User';
import { SSOCode } from '../entities/SSOCode';
import { KeycloakService } from './KeycloakService';

// Build the JWKS verifier lazily (config must be loaded first)
function buildJwks() {
  const issuer = `${config.keycloak.baseUrl}/realms/${config.keycloak.realm}`;
  const jwksUri = `${issuer}/protocol/openid-connect/certs`;
  const jwks = createRemoteJWKSet(new URL(jwksUri), {
    cooldownDuration: 30_000,  // min 30s between JWKS re-fetches
    cacheMaxAge: 600_000,      // cache keys for 10 minutes
  });
  return { issuer, jwks };
}

let _verifier: ReturnType<typeof buildJwks> | null = null;
function getVerifier() {
  if (!_verifier) _verifier = buildJwks();
  return _verifier;
}

export class KeycloakSSOService {
  private userRepo = AppDataSource.getRepository(User);
  private ssoCodeRepo = AppDataSource.getRepository(SSOCode);
  private keycloakService = new KeycloakService();

  /**
   * Verifies the Keycloak access token cryptographically.
   * Uses the realm's public JWKS endpoint — no shared secret needed.
   * Audience check omitted here; enable it once a Keycloak audience mapper is configured.
   */
  async verifyKeycloakToken(token: string): Promise<void> {
    const { jwks, issuer } = getVerifier();
    await jwtVerify(token, jwks, {
      issuer,
      algorithms: ['RS256'],
    });
  }

  /**
   * Finds or creates a local user record from a verified Keycloak token.
   * Lookup order: payTodayUserId (Keycloak sub) → email → create new.
   * Existing accounts with the same email are automatically linked.
   */
  async findOrCreateUser(accessToken: string): Promise<User> {
    // Call Keycloak /userinfo to get profile fields
    const profile = await this.keycloakService.getUserProfile(accessToken);

    const keycloakId = (profile.id || profile.sub || '').trim();
    const email = (profile.email || '').toLowerCase().trim();

    if (!email) throw new Error('Keycloak profile is missing an email address');

    let user: User | null = null;
    if (keycloakId) {
      user = await this.userRepo.findOne({ where: { payTodayUserId: keycloakId } });
    }
    if (!user) {
      user = await this.userRepo.findOne({ where: { email } });
    }
    if (!user) {
      user = new User();
    }

    // Name with fallback chain: explicit fields → full name split → username split → 'Unknown'
    const username = profile.username || '';
    const fullNameParts = (profile.name || '').split(' ').filter(Boolean);
    user.firstName = profile.firstName || fullNameParts[0] || username.split('.')[0] || 'Unknown';
    user.lastName  = profile.lastName  || fullNameParts.slice(1).join(' ') || '';

    user.email          = email;
    user.isPayTodayUser = true;
    user.payTodayUserId = keycloakId || user.payTodayUserId || '';
    user.payTodayRealm  = config.keycloak.realm;
    user.isActive       = true;
    user.role           = user.role || 'user';

    if (profile.emailVerified || profile.email_verified) {
      user.emailVerifiedAt = user.emailVerifiedAt || new Date();
    }

    // Keycloak users don't have a local password — store an unusable bcrypt hash
    if (!user.password) {
      const randomBytes = crypto.randomBytes(32).toString('hex');
      user.password = await bcrypt.hash(randomBytes, 10);
    }

    return this.userRepo.save(user);
  }

  /** INSERT a single-use UUID code into the DB, valid for 60 seconds. */
  async generateSSOCode(userId: number): Promise<string> {
    const code = crypto.randomUUID();
    const entry = this.ssoCodeRepo.create({
      code,
      userId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await this.ssoCodeRepo.save(entry);
    return code;
  }

  /**
   * SELECT the code row, DELETE it immediately (single-use regardless of validity),
   * then check expiry. Returns userId on success, null on failure.
   */
  async consumeSSOCode(code: string): Promise<number | null> {
    const entry = await this.ssoCodeRepo.findOne({ where: { code } });
    if (entry) {
      await this.ssoCodeRepo.delete({ id: entry.id }); // always delete
    }
    if (!entry) return null;
    if (entry.expiresAt < new Date()) return null;
    return entry.userId;
  }

  /** Called by the cleanup job to purge stale rows. */
  async cleanupExpiredCodes(): Promise<number> {
    const result = await this.ssoCodeRepo
      .createQueryBuilder()
      .delete()
      .where('expires_at < :now', { now: new Date() })
      .execute();
    return result.affected || 0;
  }
}
```

### KeycloakService.getUserProfile

This is a separate existing service that calls the Keycloak `/userinfo` endpoint:

```typescript
async getUserProfile(accessToken: string): Promise<KeycloakUserProfile> {
  const response = await axios.get(
    `${this.baseUrl}/realms/${this.realm}/protocol/openid-connect/userinfo`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return response.data;
}
```

`KeycloakUserProfile` includes: `id`, `sub`, `username`, `email`, `email_verified`, `firstName`, `lastName`, `name`.

---

## 7. Backend — API routes

Two new Express routes, mounted under `/api/auth`:

```typescript
// src/routes/keycloak-sso.ts
import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { AppDataSource } from '../config/database';
import { User } from '../entities/User';
import { RefreshToken } from '../entities/RefreshToken';
import { KeycloakSSOService } from '../services/KeycloakSSOService';
import { config } from '../config/config';
import { ssoRateLimiter } from '../middleware/rateLimiters';

const router = Router();
const ssoService = new KeycloakSSOService();

// Redirect destination allowlist — add paths as needed
const ALLOWED_REDIRECTS = [
  /^\/$/,
  /^\/events\/\d+$/,
  /^\/my-tickets$/,
  /^\/registrations\/\d+$/,
];

function sanitizeRedirect(raw: unknown): string {
  const path = String(raw || '/').slice(0, 500);
  return ALLOWED_REDIRECTS.some(p => p.test(path)) ? path : '/';
}

// ─── POST /api/auth/keycloak-sso ────────────────────────────────────────────
// Called by the mobile app. No CSRF token required (native HTTP client).
router.post('/keycloak-sso', ssoRateLimiter, async (req: Request, res: Response) => {
  try {
    // 1. Validate shared app secret
    const appKey = req.headers['x-app-key'];
    if (!config.sso.appKey || appKey !== config.sso.appKey) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    // 2. Extract and validate Bearer token
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing or malformed Authorization header' });
    }
    const token = authHeader.slice(7);

    // 3. Verify Keycloak token (signature + issuer)
    await ssoService.verifyKeycloakToken(token);

    // 4. Find or create the local user
    const user = await ssoService.findOrCreateUser(token);

    // 5. Issue a 60-second one-time code
    const code = await ssoService.generateSSOCode(user.id);

    // 6. Build and return the redirect URL
    const redirectPath = sanitizeRedirect(req.body?.redirect);
    const frontendBase = config.urls.frontend.replace(/\/$/, '');
    const redirectUrl  = `${frontendBase}/auth/sso?code=${code}&redirect=${encodeURIComponent(redirectPath)}`;

    return res.json({ success: true, redirectUrl });
  } catch (err) {
    console.error('[SSO] keycloak-sso error:', err instanceof Error ? err.message : err);
    return res.status(401).json({
      error: 'Token verification failed',
      reason: err instanceof Error ? err.message : 'Unknown',
    });
  }
});

// ─── POST /api/auth/keycloak-callback ───────────────────────────────────────
// Called by the browser (/auth/sso page) to exchange code for a session.
router.post('/keycloak-callback', async (req: Request, res: Response) => {
  try {
    const { code } = req.body as { code?: string };
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'Missing code' });
    }

    // Consume the one-time code
    const userId = await ssoService.consumeSSOCode(code);
    if (!userId) {
      return res.status(401).json({ error: 'SSO code expired or invalid', code: 'SSO_CODE_INVALID' });
    }

    // Load the user
    const userRepo = AppDataSource.getRepository(User);
    const user = await userRepo.findOne({ where: { id: userId } });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'User not found or inactive', code: 'USER_NOT_FOUND' });
    }

    // Issue session cookies (same as a normal login)
    await issueTokensForUser(res, user);
    user.lastLoginAt = new Date();
    await userRepo.save(user);

    return res.json({
      success: true,
      user: { id: user.id, email: user.email, firstName: user.firstName,
              lastName: user.lastName, role: user.role },
    });
  } catch (err) {
    console.error('[SSO] keycloak-callback error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ error: 'SSO session creation failed' });
  }
});

export default router;
```

**Session cookie issuance** (`issueTokensForUser`) mirrors the existing login flow exactly:
- Signs an `accessToken` JWT (short-lived, e.g. 15m) with `{ userId, email, role, sessionVersion }`
- Signs a `refreshToken` JWT (long-lived, e.g. 7d) with `{ userId, type: 'refresh', familyId, jti }`
- Persists a hashed refresh token to the `refresh_tokens` table for reuse detection
- Sets both as `httpOnly` cookies with `Secure` and `SameSite` appropriate to environment

**Mount in `index.ts`:**

```typescript
import keycloakSSORoutes from './routes/keycloak-sso';
app.use('/api/auth', keycloakSSORoutes);
```

---

## 8. Backend — rate limiter

```typescript
// src/middleware/rateLimiters.ts  (add alongside existing limiters)
export const ssoRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,                  // 10 SSO initiations per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many SSO requests. Please try again shortly.' },
  keyGenerator: (req: Request) => req.ip || 'unknown',
});
```

---

## 9. Backend — CSRF exemptions

Both SSO endpoints must be exempt from CSRF verification:

- `/api/auth/keycloak-sso` — called by the mobile app (native HTTP client, no browser CSRF token)
- `/api/auth/keycloak-callback` — the browser calls this but submits a one-time code, not a session-backed state mutation

Add both to your CSRF exempt paths list:

```typescript
const csrfExemptPaths = [
  // ... existing exempt paths ...
  '/api/auth/keycloak-sso',
  '/api/auth/keycloak-callback',
];
```

---

## 10. Backend — token cleanup job

Add expired SSO code cleanup to your existing scheduled cleanup job:

```typescript
import { KeycloakSSOService } from '../services/KeycloakSSOService';

export class TokenCleanupJob {
  private ssoService = new KeycloakSSOService();

  async cleanupExpiredSSOCodes() {
    try {
      const deleted = await this.ssoService.cleanupExpiredCodes();
      if (deleted > 0) {
        console.log(`Token cleanup: removed ${deleted} expired SSO codes`);
      }
    } catch (error) {
      console.error('SSO code cleanup error:', error);
    }
  }

  startCleanupJob() {
    setInterval(() => {
      this.cleanupExpiredTokens();
      this.cleanupExpiredSSOCodes(); // add this
    }, 24 * 60 * 60 * 1000);

    this.cleanupExpiredTokens();
    this.cleanupExpiredSSOCodes();   // and this
  }
}
```

This is a safety net only — codes are deleted on consumption anyway. It catches codes that were issued but the browser was never opened.

---

## 11. Frontend — /auth/sso handoff page

Create `app/auth/sso/page.tsx` (Next.js App Router):

```tsx
"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { config } from "@/config/config"

type Status = "pending" | "success" | "error"

export default function SSOHandoffPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [status, setStatus] = useState<Status>("pending")
  const [errorMsg, setErrorMsg] = useState("")
  const exchanged = useRef(false)  // prevent double-fire in React StrictMode

  useEffect(() => {
    if (exchanged.current) return
    exchanged.current = true

    const code     = searchParams.get("code")
    const redirect = searchParams.get("redirect") || "/"

    if (!code) {
      router.replace(`/login?error=sso_missing&redirect=${encodeURIComponent(redirect)}`)
      return
    }

    const exchange = async () => {
      try {
        const res = await fetch(`${config.apiUrl}/auth/keycloak-callback`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",  // required to receive httpOnly cookies
          body: JSON.stringify({ code }),
        })

        if (!res.ok) {
          const data = await res.json().catch(() => ({}))
          throw new Error(data?.error || "SSO failed")
        }

        setStatus("success")
        setTimeout(() => router.replace(redirect), 500)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Unknown error")
        setStatus("error")
        // Redirect to login, preserving the intended destination
        setTimeout(() =>
          router.replace(`/login?error=sso_expired&redirect=${encodeURIComponent(redirect)}`),
          2000
        )
      }
    }

    exchange()
  }, [router, searchParams])

  // Render spinner / success / error states
  // ...
}
```

**Key implementation notes:**

- `credentials: "include"` is mandatory — without it the browser discards the `Set-Cookie` headers from the callback response
- The `useRef(false)` guard prevents the effect from running twice in React 18 StrictMode (which mounts components twice in development)
- On `SSO_CODE_INVALID`, optionally call your auth context's `refreshUser()` before showing an error — the session may already exist if the user double-tapped the link
- The page never stores the code or token anywhere — it is consumed in a single fetch and discarded

---

## 12. Security controls summary

| Control | Implementation | What it prevents |
|---|---|---|
| Token in Authorization header | `Authorization: Bearer` only, never in URL | Browser history / log exposure of Keycloak token |
| X-App-Key shared secret | Header `x-app-key` validated against `config.sso.appKey` | Arbitrary callers using the SSO endpoint |
| JWKS signature verification | `jose` `jwtVerify` with RS256 | Forged or tampered tokens |
| Issuer check | `issuer` option in `jwtVerify` | Tokens from other Keycloak realms |
| Single-use code | Row deleted on first consumption attempt | Code replay attacks |
| 60-second TTL | `expiresAt` checked after SELECT | Intercepted codes from logs/history |
| 128-bit UUID code | `crypto.randomUUID()` | Brute-force guessing |
| Redirect allowlist | Regex pattern matching | Open redirect attacks |
| Rate limiting | 10 req/min per IP | Token-flooding / brute-force abuse |
| CSRF exemption | Paths added to exempt list | Prevents CSRF middleware from blocking legitimate mobile requests |

**Not yet implemented (future hardening):**

- **Audience (`aud`) check** — add `audience: "<keycloak-client-id>"` to `jwtVerify` options once the app developer configures a Keycloak audience mapper on their client

---

## 13. User entity requirements

The local `User` entity needs these columns to support SSO users:

| Column | Type | Purpose |
|---|---|---|
| `isPayTodayUser` | `boolean` | Flag that this account was created/linked via Keycloak SSO |
| `payTodayUserId` | `varchar(255)` nullable | Keycloak `sub` claim — primary lookup key |
| `payTodayRealm` | `varchar(255)` nullable | Keycloak realm name |
| `emailVerifiedAt` | `datetime` nullable | Set on create if Keycloak reports email as verified |
| `password` | `varchar(255)` NOT NULL | Store a random unusable bcrypt hash for SSO-only accounts |

The `password` column must have a value because it is typically NOT NULL in the schema. Bcrypt-hashing a random 32-byte hex string produces a valid hash that can never be matched by any real password input.

---

## 14. Adapting for a new application

To implement this pattern in a different web application:

### Backend checklist

- [ ] Install `jose` (`npm install jose`)
- [ ] Add `KEYCLOAK_BASE_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_SSO_APP_KEY` to env and config
- [ ] Create the `sso_codes` table (see section 5 — adapt SQL dialect for your DB)
- [ ] Create a `KeycloakSSOService` equivalent (see section 6)
- [ ] Implement a `getUserProfile(accessToken)` method that calls Keycloak `/userinfo`
- [ ] Create the two route handlers (section 7)
- [ ] Add `ssoRateLimiter` (section 8)
- [ ] Exempt both paths from CSRF (section 9)
- [ ] Add cleanup to your scheduled job (section 10)
- [ ] Ensure your `User` entity has the required columns (section 13)
- [ ] Mount the routes and add env vars
- [ ] Run the migration

### Frontend checklist

- [ ] Create `/auth/sso` page (or equivalent route in your framework)
- [ ] On page load, read `code` and `redirect` from URL params
- [ ] POST `{ code }` to `/api/auth/keycloak-callback` with `credentials: "include"`
- [ ] On success, update auth state and navigate to `redirect`
- [ ] On failure, navigate to `/login?error=sso_expired&redirect=<original>`

### Mobile app checklist

- [ ] Obtain the `KEYCLOAK_SSO_APP_KEY` value from the portal team
- [ ] Store it securely (environment config, not hardcoded in source)
- [ ] Before opening any deep link, POST to `/api/auth/keycloak-sso` with:
  - `Authorization: Bearer <current_keycloak_access_token>`
  - `X-App-Key: <app_key>`
  - Body: `{ "redirect": "<path>" }` where path is in the allowed list
- [ ] Open `redirectUrl` from the response in the device's default browser within 60 seconds
- [ ] Handle errors: refresh the Keycloak token if you get a 401, retry once

### Allowed redirect paths

The backend allowlist must be configured to include the paths your app will use. Edit `ALLOWED_REDIRECTS` in the route file:

```typescript
const ALLOWED_REDIRECTS = [
  /^\/$/,
  /^\/events\/\d+$/,       // example — replace with your routes
  /^\/products\/\d+$/,
  /^\/dashboard$/,
];
```

---

## 15. Testing without the mobile app

**Step 1 — Get a Keycloak token:**

```bash
curl -X POST "https://<KEYCLOAK_BASE_URL>/realms/<REALM>/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=password" \
  -d "client_id=<CLIENT_ID>" \
  -d "client_secret=<CLIENT_SECRET>" \
  -d "scope=openid" \
  -d "username=<test_user_email>" \
  -d "password=<test_user_password>"
```

Copy `access_token` from the response.

**Step 2 — Call the SSO endpoint:**

```bash
curl -X POST "https://your-portal.com/api/auth/keycloak-sso" \
  -H "Authorization: Bearer <access_token>" \
  -H "X-App-Key: <KEYCLOAK_SSO_APP_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"redirect": "/events/1"}'
```

Copy `redirectUrl` from the response.

**Step 3 — Open in browser:**

Paste `redirectUrl` into your browser within 60 seconds. The `/auth/sso` page handles the rest.

**Verify success:**

- You should be redirected to the target path and appear signed in
- DevTools → Application → Cookies: `accessToken` and `refreshToken` should be present as httpOnly cookies

**Verify token claims before testing:**

Paste the `access_token` at [https://jwt.io](https://jwt.io) and confirm:
- `iss` matches `https://<KEYCLOAK_BASE_URL>/realms/<REALM>`
- `exp` is in the future
- `email` is present in the payload

---

## 16. Error reference

| Endpoint | Status | Code | Cause |
|---|---|---|---|
| `/keycloak-sso` | 401 | — | Missing or wrong `X-App-Key` header |
| `/keycloak-sso` | 401 | — | Missing or malformed `Authorization` header |
| `/keycloak-sso` | 401 | — | Token signature invalid, expired, or wrong issuer |
| `/keycloak-sso` | 429 | — | Rate limit exceeded (10 req/min per IP) |
| `/keycloak-callback` | 400 | — | Request body missing `code` field |
| `/keycloak-callback` | 401 | `SSO_CODE_INVALID` | Code expired (>60s) or already consumed |
| `/keycloak-callback` | 401 | `USER_NOT_FOUND` | User record is inactive or deleted |
| `/keycloak-callback` | 500 | — | Unexpected server error during session creation |

**Frontend handling:**
- `SSO_CODE_INVALID` → check if user is already signed in (they may have double-tapped); if not, redirect to `/login?error=sso_expired`
- Any other failure → redirect to `/login?error=sso_expired&redirect=<original_path>`
