# NedAccess Security Architecture

## Overview

This document provides a comprehensive view of the security architecture for the NedAccess platform, detailing all security layers, controls, threat mitigations, and data protection mechanisms.

**Last Updated**: February 6, 2026  
**Version**: 1.0

---

## Table of Contents

1. [Security Architecture Diagram](#security-architecture-diagram)
2. [Security Layers](#security-layers)
3. [Trust Boundaries](#trust-boundaries)
4. [Authentication Flow](#authentication-flow)
5. [Authorization Flow](#authorization-flow)
6. [Data Protection Architecture](#data-protection-architecture)
7. [Threat Model & Mitigations](#threat-model--mitigations)
8. [Security Controls Matrix](#security-controls-matrix)

---

## Security Architecture Diagram

### Complete Security Stack

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           INTERNET (UNTRUSTED)                              │
│                    ┌──────────────────────────────┐                         │
│                    │   Potential Threats:         │                         │
│                    │   • DDoS Attacks             │                         │
│                    │   • SQL Injection            │                         │
│                    │   • XSS Attacks              │                         │
│                    │   • CSRF Attacks             │                         │
│                    │   • Brute Force              │                         │
│                    │   • File Upload Exploits     │                         │
│                    └──────────────────────────────┘                         │
└────────────────────────────────┬────────────────────────────────────────────┘
                                 │ HTTPS (443)
                                 │ TLS 1.2+ with PFS
                                 ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                     SECURITY LAYER 1: NETWORK PERIMETER                     │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          WireGuard VPN (102.218.213.61)                 │ │
│ │  Protection: SSH access only via VPN tunnel                             │ │
│ │  • Encrypted tunnel (ChaCha20-Poly1305)                                 │ │
│ │  • Pre-shared keys for authentication                                   │ │
│ │  • Hides SSH port from public internet                                  │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          UFW Firewall (Ubuntu)                          │ │
│ │  Protection: Port-level access control                                  │ │
│ │  • ALLOW: 443/tcp (HTTPS public)                                        │ │
│ │  • ALLOW: 80/tcp (HTTP → 443 redirect)                                  │ │
│ │  • ALLOW: 51820/udp (WireGuard VPN)                                     │ │
│ │  • ALLOW: 22/tcp (SSH from VPN IPs only)                                │ │
│ │  • DENY: All other incoming                                             │ │
│ │  • Internal services (4001, 1433) NOT exposed                           │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Fail2Ban (IDS)                                 │ │
│ │  Protection: Intrusion detection and prevention                         │ │
│ │  • SSH brute force: Ban after 3 failed attempts (1 hour)                │ │
│ │  • Nginx rate limit: Ban after 5 violations (1 hour)                    │ │
│ │  • Scans auth.log and nginx error.log                                   │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────┬────────────────────────────────────────────┘
                                 │
                                 ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                    SECURITY LAYER 2: REVERSE PROXY (NGINX)                 │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                      SSL/TLS Termination                                │ │
│ │  Protection: Encrypted communication                                    │ │
│ │  • Protocols: TLS 1.2, TLS 1.3 ONLY                                     │ │
│ │  • Ciphers: AES-GCM, ChaCha20-Poly1305 (PFS enabled)                    │ │
│ │  • HSTS: max-age=31536000; includeSubDomains; preload                   │ │
│ │  • Certificate: Let's Encrypt / Commercial CA                           │ │
│ │  • OCSP Stapling: Enabled                                               │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                      Rate Limiting                                      │ │
│ │  Protection: DoS/DDoS mitigation                                        │ │
│ │  • Global: 60 requests/min per IP (burst: 10)                           │ │
│ │  • Whitelist: Corporate IP (163.201.226.52)                             │ │
│ │  • Zone storage: 10MB in-memory                                         │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                      Security Headers                                   │ │
│ │  Protection: Browser-level security                                     │ │
│ │  • X-Frame-Options: DENY (clickjacking)                                 │ │
│ │  • X-Content-Type-Options: nosniff (MIME sniffing)                      │ │
│ │  • X-XSS-Protection: 1; mode=block                                      │ │
│ │  • Referrer-Policy: strict-origin-when-cross-origin                     │ │
│ │  • Content-Security-Policy: [Strict directives]                         │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                      Request Size Limits                                │ │
│ │  Protection: Large payload attacks                                      │ │
│ │  • client_max_body_size: 25-50MB                                        │ │
│ │  • client_body_buffer_size: 1k                                          │ │
│ │  • large_client_header_buffers: 2 1k                                    │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
└───────┬─────────────────────────────────────────────────┬───────────────────┘
        │ Static Files (/)                                │ API (/api/*)
        │ No authentication required                       │ Authentication required
        ▼                                                 ▼
┌──────────────────┐                          ┌────────────────────────────────┐
│    Frontend      │                          │     Backend API                │
│    (React SPA)   │◄─────────────────────────┤     (Express.js)               │
└──────────────────┘    API Calls (HTTPS)     └────────────────────────────────┘
                                                           │
                                                           │
                                                           ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                 SECURITY LAYER 3: APPLICATION SECURITY                      │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                    AUTHENTICATION SUBSYSTEM                           │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Multi-Source Authentication                                     │ │ │
│  │  │  ┌────────────────────┐    ┌────────────────────────────────┐  │ │ │
│  │  │  │  Local Auth        │    │  PayToday SSO (Keycloak)       │  │ │ │
│  │  │  │  • Email/Password  │    │  • OAuth2 ROPC                  │  │ │ │
│  │  │  │  • bcrypt (cost 12)│    │  • Auto-provisioning           │  │ │ │
│  │  │  │  • Common pwd check│    │  • Email sync                   │  │ │ │
│  │  │  └────────────────────┘    └────────────────────────────────┘  │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Account Protection                                              │ │ │
│  │  │  • Account Lockout: 5 failed attempts → 15 min ban              │ │ │
│  │  │  • Rate Limiting: 10 attempts/min per IP                        │ │ │
│  │  │  • Password Policy: Min 8 chars, complexity requirements        │ │ │
│  │  │  • Anti-enumeration: Unified error messages                     │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Multi-Factor Authentication                                    │ │ │
│  │  │  • OTP for inactive users (30+ days)                            │ │ │
│  │  │  • 6-digit code, bcrypt hashed (cost 10)                        │ │ │
│  │  │  • 10-minute expiration                                         │ │ │
│  │  │  • 5 attempt limit                                              │ │ │
│  │  │  • Email delivery via SendGrid                                  │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Session Management                                             │ │ │
│  │  │  • JWT with HS256 (HMAC-SHA256)                                 │ │ │
│  │  │  • Access Token: 1 hour expiry                                  │ │ │
│  │  │  • Refresh Token: 5 days expiry                                 │ │ │
│  │  │  • Absolute Session: 5 days maximum                             │ │ │
│  │  │  • Server-side revocation (revoked_tokens table)                │ │ │
│  │  │  • httpOnly, Secure, SameSite=lax cookies                       │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                    AUTHORIZATION SUBSYSTEM                            │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Role-Based Access Control (RBAC)                               │ │ │
│  │  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐       │ │ │
│  │  │  │  Admin   │  │   OPS    │  │  Agent   │  │   User   │       │ │ │
│  │  │  │  Full    │  │ Product  │  │ Client   │  │   Own    │       │ │ │
│  │  │  │  Access  │  │  Scoped  │  │  Mgmt    │  │Resources │       │ │ │
│  │  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘       │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Authorization Middleware                                       │ │ │
│  │  │  • requireAuth: JWT validation + revocation check               │ │ │
│  │  │  • requireRole: Role-based access                               │ │ │
│  │  │  • requireOwnerOrRole: Resource ownership                       │ │ │
│  │  │  • requireProductAccess: OPS product scoping                    │ │ │
│  │  │  • requireAgentOrOwner: Agent client relationships              │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  API Key Authorization                                          │ │ │
│  │  │  • Format: sk_<64-hex-chars>                                    │ │ │
│  │  │  • SHA256 hashed storage                                        │ │ │
│  │  │  • Timing-safe comparison                                       │ │ │
│  │  │  • Scope-based permissions (10+ scopes)                         │ │ │
│  │  │  • Usage tracking (last_used_at)                                │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                    INPUT VALIDATION SUBSYSTEM                         │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Parameter Validation                                           │ │ │
│  │  │  • Zod schema validation (type-safe)                            │ │ │
│  │  │  • Route parameters: z.coerce.number().int().positive()         │ │ │
│  │  │  • Query parameters: pagination, filters, sorting               │ │ │
│  │  │  • Request body: nested object validation                       │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Form Schema Validation                                         │ │ │
│  │  │  • Dynamic form validation against DB schema                    │ │ │
│  │  │  • Max 200 fields per request (DoS protection)                  │ │ │
│  │  │  • Field key format: section.field                              │ │ │
│  │  │  • System fields allowed (backend-set)                          │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Custom Validators                                              │ │ │
│  │  │  • Email: RFC-compliant + disposable domain check               │ │ │
│  │  │  • Phone: International format validation                       │ │ │
│  │  │  • ID Number: Namibian ID validation                            │ │ │
│  │  │  • Bank Account: Bank-specific validation                       │ │ │
│  │  │  • Currency: Amount range + decimal places                      │ │ │
│  │  │  • Dropdown: Database-backed value validation                   │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Sanitization                                                   │ │ │
│  │  │  • HTML escaping (XSS prevention)                               │ │ │
│  │  │  • Script pattern removal                                       │ │ │
│  │  │  • URL protocol whitelist (http/https only)                     │ │ │
│  │  │  • Filename sanitization (traversal prevention)                 │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                    FILE UPLOAD SECURITY SUBSYSTEM                     │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Filename Validation                                            │ │ │
│  │  │  • Directory traversal check (../, /, \)                        │ │ │
│  │  │  • Null byte detection (\0, %00)                                │ │ │
│  │  │  • Control character removal                                    │ │ │
│  │  │  • Windows reserved names (CON, PRN, AUX)                       │ │ │
│  │  │  • Unicode normalization (homograph attacks)                    │ │ │
│  │  │  • Max length: 255 characters                                   │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Magic Byte Validation                                          │ │ │
│  │  │  • Verify actual file type (not claimed MIME)                   │ │ │
│  │  │  • JPEG: FF D8 FF                                               │ │ │
│  │  │  • PNG: 89 50 4E 47                                             │ │ │
│  │  │  • PDF: 25 50 44 46 (%PDF)                                      │ │ │
│  │  │  • Block mismatched types                                       │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Content Scanning                                               │ │ │
│  │  │  • Executable signature detection (PE, ELF, Mach-O)             │ │ │
│  │  │  • Embedded script detection (JS, VBS)                          │ │ │
│  │  │  • PDF security scan (JavaScript, launch actions)               │ │ │
│  │  │  • Polyglot file detection                                      │ │ │
│  │  │  • ZIP bomb detection                                           │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  File Size & Type Limits                                        │ │ │
│  │  │  • Max size: 10MB per file                                      │ │ │
│  │  │  • Max files: 5 per upload                                      │ │ │
│  │  │  • Allowed: JPEG, PNG, PDF, GIF, WEBP, BMP, TIFF               │ │ │
│  │  │  • Blocked: EXE, BAT, JS, PHP, ZIP, etc. (30+ extensions)      │ │ │
│  │  │  • Double extension detection                                   │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                    API SECURITY SUBSYSTEM                             │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  SQL Injection Prevention                                       │ │ │
│  │  │  • 100% parameterized queries (@0, @1, @2 placeholders)         │ │ │
│  │  │  • Centralized queries (backend/src/queries/)                   │ │ │
│  │  │  • ESLint enforcement (no inline SQL in routes)                 │ │ │
│  │  │  • TypeORM for migrations only                                  │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  XSS Prevention                                                 │ │ │
│  │  │  • Content Security Policy (strict directives)                  │ │ │
│  │  │  • HTML entity escaping (&, <, >, ", ', /, `, =)                │ │ │
│  │  │  • Script pattern removal                                       │ │ │
│  │  │  • Dangerous content detection                                  │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  CSRF Prevention                                                │ │ │
│  │  │  • Cookie-based CSRF tokens (XSRF-TOKEN)                        │ │ │
│  │  │  • Conditional protection (exempt JWT, API keys, public)        │ │ │
│  │  │  • SameSite=lax cookies                                         │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Rate Limiting                                                  │ │ │
│  │  │  • Global: 300 req/min (express-rate-limit)                     │ │ │
│  │  │  • Login: 10 req/min per IP                                     │ │ │
│  │  │  • Upload: 40 req/min (authenticated)                           │ │ │
│  │  │  • Applications: 100 req/min                                    │ │ │
│  │  │  • In-memory storage with burst allowance                       │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────┬──────────────────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                    SECURITY LAYER 4: DATA PROTECTION                        │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                    ENCRYPTION AT REST                                 │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Password Storage                                               │ │ │
│  │  │  • Algorithm: bcrypt                                            │ │ │
│  │  │  • Cost Factor: 12 (4,096 rounds)                               │ │ │
│  │  │  • Automatic per-password salt                                  │ │ │
│  │  │  • Storage: users.password_hash (NVARCHAR(255))                 │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  API Key Storage                                                │ │ │
│  │  │  • Algorithm: SHA256 (one-way hash)                             │ │ │
│  │  │  • Timing-safe comparison (crypto.timingSafeEqual)              │ │ │
│  │  │  • Original key shown only once                                 │ │ │
│  │  │  • Storage: api_keys.key_hash                                   │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Secrets Encryption                                             │ │ │
│  │  │  • Algorithm: AES-256-GCM                                        │ │ │
│  │  │  • Key: SECRETS_ENC_KEY (SHA256-derived 32 bytes)               │ │ │
│  │  │  • IV: Random 12 bytes per encryption                           │ │ │
│  │  │  • Auth tag: 16 bytes (tamper detection)                        │ │ │
│  │  │  • Used for: AWS creds, Email API keys                          │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  SFTP Credentials Encryption                                    │ │ │
│  │  │  • Algorithm: AES-256-CBC                                        │ │ │
│  │  │  • Key: SFTP_ENCRYPTION_KEY                                     │ │ │
│  │  │  • IV: Random 16 bytes per encryption                           │ │ │
│  │  │  • Used for: SFTP passwords, private keys                       │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Document Storage                                               │ │ │
│  │  │  • Primary: Database BLOBs (VARBINARY(MAX))                     │ │ │
│  │  │  • Tables: kyc_documents, application_documents                 │ │ │
│  │  │  • Database TDE: Optional (SQL Server feature)                  │ │ │
│  │  │  • Benefit: Transactional consistency, audit trail              │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Certificate Signatures                                         │ │ │
│  │  │  • Algorithm: HMAC-SHA256                                        │ │ │
│  │  │  • Secret: CERTIFICATE_SIGNING_SECRET                           │ │ │
│  │  │  • Message: certificateId.kycId.userId                          │ │ │
│  │  │  • Prevents: Certificate URL tampering                          │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │                    ENCRYPTION IN TRANSIT                              │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  HTTPS/TLS                                                      │ │ │
│  │  │  • Protocols: TLS 1.2, TLS 1.3                                  │ │ │
│  │  │  • Key Exchange: ECDHE, DHE (Perfect Forward Secrecy)           │ │ │
│  │  │  • Cipher: AES-128/256-GCM, ChaCha20-Poly1305                   │ │ │
│  │  │  • Hash: SHA256, SHA384                                         │ │ │
│  │  │  • Certificate: Let's Encrypt or Commercial CA                  │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  Database Connection                                            │ │ │
│  │  │  • TLS encryption: encrypt=true (mssql driver)                  │ │ │
│  │  │  • Certificate validation in production                         │ │ │
│  │  │  • Connection string: Contains TLS params                       │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  │  ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │  │  External API Calls                                             │ │ │
│  │  │  • AWS SDK: Automatic HTTPS enforcement                         │ │ │
│  │  │  • Keycloak: HTTPS for all OAuth2 flows                         │ │ │
│  │  │  • SendGrid: HTTPS API calls                                    │ │ │
│  │  └─────────────────────────────────────────────────────────────────┘ │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────┬──────────────────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                  SECURITY LAYER 5: DATABASE (MS SQL Server)                 │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Access Control                                 │ │
│ │  • Database User: nedaccess_app (limited permissions)                   │ │
│ │  • Permissions: SELECT, INSERT, UPDATE, DELETE only                     │ │
│ │  • Denied: ALTER, DROP, CREATE                                          │ │
│ │  • Separate admin user for migrations                                   │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Connection Security                            │ │
│ │  • TLS encryption: Required (encrypt=true)                              │ │
│ │  • Connection pooling: Max 10, Min 2 connections                        │ │
│ │  • Timeout: 30 seconds (connection + request)                           │ │
│ │  • IP Whitelist: Application server IP only                             │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Data Protection                                │ │
│ │  • TDE (Transparent Data Encryption): Optional, AES-256                 │ │
│ │  • Backup Encryption: Compressed and encrypted backups                  │ │
│ │  • Audit Logging: All access logged to audit_log table                  │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Backup & Recovery                              │ │
│ │  • Full Backup: Daily at 2 AM                                           │ │
│ │  • Transaction Log: Hourly backups                                      │ │
│ │  • Retention: 30 days on-site, 90 days off-site                         │ │
│ │  • Testing: Monthly restore tests                                       │ │
│ │  • RTO: 4 hours, RPO: 1 hour                                            │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                   SECURITY LAYER 6: MONITORING & AUDIT                      │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Security Event Logging                         │ │
│ │  • 30+ Event Types: LOGIN, LOGOUT, ACCESS_DENIED, etc.                  │ │
│ │  • Storage: audit_log table (365-day retention)                         │ │
│ │  • Fields: event_type, user_id, ip, user_agent, metadata, timestamp     │ │
│ │  • Indexing: event_type, user_id, created_at                            │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Request Logging                                │ │
│ │  • Library: Morgan + Winston                                            │ │
│ │  • Format: Combined (Apache-style)                                      │ │
│ │  • Fields: IP, user_id, method, path, status, response_time             │ │
│ │  • Sensitive Data: Redacted (passwords, tokens)                         │ │
│ │  • Retention: 30 days                                                   │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Application Logging                            │ │
│ │  • Library: Winston (structured JSON)                                   │ │
│ │  • Levels: error, warn, info, http, debug                               │ │
│ │  • Transport: File + Console                                            │ │
│ │  • Rotation: PM2 log rotate (10MB files, 30 retained)                   │ │
│ │  • Correlation IDs: UUID per request for tracing                        │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Alerting                                       │ │
│ │  • Critical Events: Email + Slack notifications                         │ │
│ │  • Triggers: ACCOUNT_LOCKED, PRIVILEGE_ESCALATION,                      │ │
│ │              MALICIOUS_FILE_BLOCKED, VIRUS_DETECTED                     │ │
│ │  • Recipients: Security team, admin email                               │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Health Monitoring                              │ │
│ │  • Endpoints: /healthz (basic), /readyz (comprehensive)                 │ │
│ │  • Checks: Database connection, Redis, disk space                       │ │
│ │  • PM2 Status: Process health, memory usage, restarts                   │ │
│ │  • Metrics: Request latency, error rates (Prometheus-compatible)        │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│                  SECURITY LAYER 7: EXTERNAL SERVICES                        │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          AWS Services                                   │ │
│ │  ┌───────────────────────────────────────────────────────────────────┐ │ │
│ │  │  AWS Rekognition (Face Liveness)                                  │ │ │
│ │  │  • TLS: All API calls encrypted                                   │ │ │
│ │  │  • Credentials: Encrypted in DB (AES-256-GCM)                     │ │ │
│ │  │  • IAM: Limited permissions (Rekognition only)                    │ │ │
│ │  │  • Storage: Results in S3 with KMS encryption                     │ │ │
│ │  └───────────────────────────────────────────────────────────────────┘ │ │
│ │  ┌───────────────────────────────────────────────────────────────────┐ │ │
│ │  │  AWS Textract (OCR)                                               │ │ │
│ │  │  • TLS: All API calls encrypted                                   │ │ │
│ │  │  • S3 Temporary Storage: Server-side encryption (AES256)          │ │ │
│ │  │  • Lifecycle: Auto-delete after 7 days                            │ │ │
│ │  │  • IAM: Limited permissions (Textract + S3)                       │ │ │
│ │  └───────────────────────────────────────────────────────────────────┘ │ │
│ │  ┌───────────────────────────────────────────────────────────────────┐ │ │
│ │  │  AWS S3 (Document Storage)                                        │ │ │
│ │  │  • Server-Side Encryption: AES256 or KMS                          │ │ │
│ │  │  • Bucket Policy: Private (no public access)                      │ │ │
│ │  │  • Versioning: Enabled (for recovery)                             │ │ │
│ │  │  • Access Logs: Enabled                                           │ │ │
│ │  └───────────────────────────────────────────────────────────────────┘ │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          Keycloak (SSO)                                 │ │
│ │  • Protocol: OAuth2 ROPC (Resource Owner Password Credentials)          │ │
│ │  • Transport: HTTPS only                                                │ │
│ │  • Timeout: 10 seconds (fail gracefully)                                │ │
│ │  • Token: NOT stored (only used for user info retrieval)                │ │
│ │  • Session: Managed by NedAccess (not Keycloak)                         │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────────────────────────────┐ │
│ │                          SendGrid (Email)                               │ │
│ │  • TLS: All API calls encrypted (HTTPS)                                 │ │
│ │  • API Key: Encrypted in DB (AES-256-GCM)                               │ │
│ │  • Format Validation: SG.[A-Za-z0-9_-]{22}.[A-Za-z0-9_-]{43}            │ │
│ │  • Rate Limiting: SendGrid enforced                                     │ │
│ │  • Bounce Handling: Webhook for delivery status                         │ │
│ └─────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Security Layers

### Layer 1: Network Perimeter
**Purpose**: First line of defense against external threats

**Components**:
- WireGuard VPN (SSH access only)
- UFW Firewall (port-level control)
- Fail2Ban (intrusion detection)

**Protection**:
- Hides internal services from public internet
- Blocks unauthorized port access
- Automatically bans malicious IPs

---

### Layer 2: Reverse Proxy (Nginx)
**Purpose**: HTTP/HTTPS gateway with security controls

**Components**:
- SSL/TLS termination
- Rate limiting
- Security headers
- Request size limits

**Protection**:
- Encrypted communication (TLS 1.2+)
- DoS/DDoS mitigation
- Browser-level security (CSP, HSTS)
- Large payload attacks

---

### Layer 3: Application Security
**Purpose**: Authentication, authorization, and input validation

**Components**:
- Authentication (JWT, SSO, MFA)
- Authorization (RBAC, ownership)
- Input validation (Zod schemas)
- File upload security
- API security (SQL, XSS, CSRF)

**Protection**:
- Identity verification
- Access control
- Injection attacks
- Malicious files
- Common web vulnerabilities

---

### Layer 4: Data Protection
**Purpose**: Encrypt sensitive data at rest and in transit

**Components**:
- Encryption at rest (bcrypt, AES-256)
- Encryption in transit (TLS)
- Key management
- Certificate signatures

**Protection**:
- Password security
- Data confidentiality
- Tamper detection
- Man-in-the-middle attacks

---

### Layer 5: Database Security
**Purpose**: Protect data storage layer

**Components**:
- Access control (limited permissions)
- Connection security (TLS, pooling)
- Data protection (TDE, backups)

**Protection**:
- Unauthorized database access
- Data loss (backups)
- Connection hijacking

---

### Layer 6: Monitoring & Audit
**Purpose**: Detect, log, and alert on security events

**Components**:
- Security event logging (30+ types)
- Request logging (Morgan + Winston)
- Application logging
- Alerting (email + Slack)
- Health monitoring

**Protection**:
- Incident detection
- Forensic analysis
- Compliance auditing
- Performance monitoring

---

### Layer 7: External Services
**Purpose**: Secure integration with third-party services

**Components**:
- AWS services (Rekognition, Textract, S3)
- Keycloak (SSO)
- SendGrid (Email)

**Protection**:
- Encrypted API calls
- Credential encryption
- Service-specific security

---

## Trust Boundaries

```
┌────────────────────────────────────────────────────────────┐
│                    UNTRUSTED ZONE                          │
│  • Internet users                                          │
│  • Potential attackers                                     │
│  • No assumptions about identity or intent                 │
└──────────────────┬─────────────────────────────────────────┘
                   │ Trust Boundary 1: TLS + Nginx
                   ▼
┌────────────────────────────────────────────────────────────┐
│                    SEMI-TRUSTED ZONE                       │
│  • Authenticated users                                     │
│  • Identity verified (JWT)                                 │
│  • Still validate all input                                │
│  • Apply authorization checks                              │
└──────────────────┬─────────────────────────────────────────┘
                   │ Trust Boundary 2: Authorization + Validation
                   ▼
┌────────────────────────────────────────────────────────────┐
│                    TRUSTED ZONE                            │
│  • Backend services                                        │
│  • Database (with limited access)                          │
│  • Internal communication                                  │
│  • Still encrypt sensitive data                            │
└────────────────────────────────────────────────────────────┘
```

**Key Principles**:
1. **Never trust user input** - Always validate and sanitize
2. **Verify at every boundary** - Authentication + authorization at each layer
3. **Encrypt everywhere** - Data at rest and in transit
4. **Log everything** - Security events, access, changes
5. **Fail securely** - Errors don't leak information

---

## Authentication Flow

```
┌────────────┐
│   User     │
└─────┬──────┘
      │ 1. Submit credentials
      │    (email + password)
      ▼
┌──────────────────────────────┐
│   Rate Limiter               │ 2. Check: 10 attempts/min per IP
│   (10 req/min per IP)        │    ✓ Pass → Continue
└──────────┬───────────────────┘    ✗ Fail → 429 Too Many Requests
           │
           ▼
┌──────────────────────────────┐
│   Account Lockout Check      │ 3. Check: Account locked?
│   (5 failed → 15 min ban)    │    ✓ Not locked → Continue
└──────────┬───────────────────┘    ✗ Locked → 401 Account Locked
           │
           ▼
┌──────────────────────────────┐
│   Authentication Source      │ 4. Determine auth source
│   (Local or PayToday SSO)    │    - authSource: 'local' or 'paytoday'
└──────────┬───────────────────┘
           │
           ├──────────────────┬─────────────────────┐
           │                  │                     │
           ▼ Local            ▼ PayToday           │
    ┌─────────────┐    ┌──────────────┐           │
    │  Database   │    │  Keycloak    │           │
    │  • Query    │    │  • OAuth2    │           │
    │  • bcrypt   │    │  • Get token │           │
    │    compare  │    │  • Fetch info│           │
    └──────┬──────┘    └──────┬───────┘           │
           │                  │                     │
           └──────────┬───────┘                     │
                      │                             │
                      ▼                             │
           ┌──────────────────────┐                 │
           │  Password Valid?     │ 5. Verify credentials
           │  ✓ Valid             │    ✓ Valid → Continue
           │  ✗ Invalid           │    ✗ Invalid → Increment failed attempts
           └──────────┬───────────┘                 │    Log LOGIN_FAILED
                      │ Valid                       │    Return 401
                      ▼                             │
           ┌──────────────────────┐                 │
           │  Inactivity Check    │ 6. Check last_login
           │  (30+ days?)         │    ✓ Recent → Continue
           └──────────┬───────────┘    ✗ Inactive → Generate OTP
                      │                              Send email
                      │                              Return requiresOtp: true
                      ▼                             │
           ┌──────────────────────┐                 │
           │  Generate JWT Tokens │ 7. Create tokens
           │  • Access (1h)       │    - sub: userId
           │  • Refresh (5d)      │    - roles: ['user']
           │  • sessionCreatedAt  │    - sessionCreatedAt: now
           └──────────┬───────────┘
                      │
                      ▼
           ┌──────────────────────┐
           │  Set httpOnly Cookies│ 8. Set cookies
           │  • accessToken       │    - httpOnly: true
           │  • refreshToken      │    - secure: true (prod)
           └──────────┬───────────┘    - sameSite: 'lax'
                      │
                      ▼
           ┌──────────────────────┐
           │  Update Database     │ 9. Success actions
           │  • last_login        │    - Reset failed_login_attempts
           │  • Reset attempts    │    - Update last_login
           │  • Log LOGIN_SUCCESS │    - Log security event
           └──────────┬───────────┘
                      │
                      ▼
           ┌──────────────────────┐
           │  Return Response     │ 10. Send to client
           │  { user, tokens }    │     Status: 200 OK
           └──────────────────────┘
```

---

## Authorization Flow

```
┌────────────┐
│   Request  │ POST /api/applications/:id/approve
└─────┬──────┘ Cookie: accessToken=xxx
      │
      ▼
┌──────────────────────────────┐
│   requireAuth Middleware     │ 1. Extract JWT token
│                              │    - From cookie OR
└──────────┬───────────────────┘    - Authorization: Bearer header
           │
           ▼
┌──────────────────────────────┐
│   Verify Token Signature     │ 2. JWT verification
│   (HS256 with JWT_SECRET)    │    ✓ Valid → Continue
└──────────┬───────────────────┘    ✗ Invalid → 401 Unauthorized
           │
           ▼
┌──────────────────────────────┐
│   Check Token Revocation     │ 3. Query revoked_tokens table
│   (revoked_tokens table)     │    ✓ Not revoked → Continue
└──────────┬───────────────────┘    ✗ Revoked → 401 Token Revoked
           │
           ▼
┌──────────────────────────────┐
│   Check Session Age          │ 4. sessionCreatedAt check
│   (Max 5 days absolute)      │    ✓ < 5 days → Continue
└──────────┬───────────────────┘    ✗ > 5 days → 401 Session Expired
           │
           ▼
┌──────────────────────────────┐
│   Attach User to Request     │ 5. Set req.user
│   req.user = {               │    - id: decoded.sub
│     id, roles                │    - roles: decoded.roles
│   }                          │
└──────────┬───────────────────┘
           │
           ▼
┌──────────────────────────────┐
│   requireRole('ops', 'admin')│ 6. Check required roles
│                              │    ✓ Has role → Continue
└──────────┬───────────────────┘    ✗ No role → 403 Forbidden
           │                                     Log FORBIDDEN_ACCESS
           ▼
┌──────────────────────────────┐
│   requireOwnerOrRole         │ 7. Check ownership
│   (Application ownership)    │    Query: SELECT user_id, created_by_agent_id
└──────────┬───────────────────┘           FROM applications WHERE id = ?
           │
           ├─────────────────────────┐
           │ Is admin?               │ ✓ Admin → ALLOW (bypass all checks)
           ├─────────────────────────┘
           │ Is ops?                 │ ✓ OPS → Check product access
           │                         │
           ├─────────────────────────┐
           │ Is owner?               │ ✓ user_id == req.user.id → ALLOW
           │ (user_id match)         │
           ├─────────────────────────┘
           │ Is creator?             │ ✓ created_by_agent_id == req.user.id → ALLOW
           │ (created_by_agent_id)   │
           ├─────────────────────────┘
           │ Is linked agent?        │ ✓ agent_clients relationship → ALLOW
           │ (agent_clients table)   │
           └─────────────────────────┘
                      │
                      ▼
┌──────────────────────────────┐
│   requireProductAccess       │ 8. OPS product scoping
│   (For OPS users only)       │    Query: user_product_access
└──────────┬───────────────────┘    ✓ Has access → Continue
           │                        ✗ No access → 403 Forbidden
           ▼
┌──────────────────────────────┐
│   Check Application Status   │ 9. Workflow state check
│   (editableBy from workflow) │    - Is state editable by user role?
└──────────┬───────────────────┘    ✓ Editable → Continue
           │                        ✗ Not editable → 400 Invalid Status
           ▼
┌──────────────────────────────┐
│   Execute Route Handler      │ 10. Process request
│   (approveApplication)       │     - Update database
└──────────┬───────────────────┘     - Log security event
           │                         - Return response
           ▼
┌──────────────────────────────┐
│   Log Security Event         │ 11. Audit trail
│   APPLICATION_APPROVED       │     - event_type, user_id, metadata
└──────────────────────────────┘
```

---

## Data Protection Architecture

### Encryption Key Hierarchy

```
┌─────────────────────────────────────────────────────────┐
│              MASTER KEYS (Environment Variables)        │
├─────────────────────────────────────────────────────────┤
│  • JWT_SECRET (32+ chars, random)                       │
│  • SECRETS_ENC_KEY (random string)                      │
│  • FILE_PATH_ENC_KEY (random string)                    │
│  • SFTP_ENCRYPTION_KEY (random string)                  │
│  • CERTIFICATE_SIGNING_SECRET (random string)           │
│  • DOWNLOAD_SIGNING_SECRET (random string)              │
└──────────────────┬──────────────────────────────────────┘
                   │ SHA256 derivation (32 bytes)
                   ▼
┌─────────────────────────────────────────────────────────┐
│              DERIVED KEYS (Runtime)                     │
├─────────────────────────────────────────────────────────┤
│  crypto.createHash('sha256')                            │
│    .update(MASTER_KEY)                                  │
│    .digest()                                            │
│    .subarray(0, 32)  // 32 bytes for AES-256            │
└──────────────────┬──────────────────────────────────────┘
                   │
                   ▼
┌─────────────────────────────────────────────────────────┐
│              ENCRYPTION OPERATIONS                      │
├─────────────────────────────────────────────────────────┤
│  AES-256-GCM (Secrets)                                  │
│  ├─ Random IV (12 bytes)                                │
│  ├─ Auth Tag (16 bytes)                                 │
│  └─ Output: iv + authTag + encrypted                    │
│                                                          │
│  AES-256-CBC (SFTP)                                     │
│  ├─ Random IV (16 bytes)                                │
│  └─ Output: iv + encrypted                              │
│                                                          │
│  HMAC-SHA256 (Certificates)                             │
│  └─ Output: 64-char hex signature                       │
└─────────────────────────────────────────────────────────┘
```

### Data Classification & Protection

| Data Type | Classification | Encryption | Access Control | Audit |
|-----------|---------------|------------|----------------|-------|
| Passwords | Critical | bcrypt (cost 12) | Owner only | All access logged |
| API Keys | Critical | SHA256 hash | Admin only | All access logged |
| AWS Credentials | Critical | AES-256-GCM | System only | All access logged |
| Email API Keys | Critical | AES-256-GCM | System only | All access logged |
| SFTP Credentials | Critical | AES-256-CBC | System only | All access logged |
| National ID | Sensitive | Database TDE | Owner, OPS, Admin | All access logged |
| Documents | Sensitive | Database BLOB + TDE | Owner, OPS, Admin | All access logged |
| Email Address | Sensitive | None (indexed) | Owner, OPS, Admin | All access logged |
| Phone Number | Sensitive | None | Owner, OPS, Admin | All access logged |
| Application Answers | Sensitive | Database TDE | Owner, Agent, OPS, Admin | Changes logged |
| JWT Tokens | Sensitive | HS256 signed | Session owner | Issued/revoked logged |
| Audit Logs | Internal | None | Admin only | Write-only (immutable) |

---

## Threat Model & Mitigations

### OWASP Top 10 (2021) Coverage

| Threat | Risk Level | Mitigation | Location |
|--------|-----------|------------|----------|
| **A01: Broken Access Control** | Critical | • RBAC with 4 roles<br>• Resource ownership validation<br>• Product-level access control<br>• Workflow state permissions<br>• API key scopes | `middleware/auth.ts`<br>`middleware/productAccess.ts` |
| **A02: Cryptographic Failures** | Critical | • TLS 1.2+ (PFS)<br>• bcrypt (cost 12)<br>• AES-256-GCM/CBC<br>• Database TDE<br>• Certificate validation | `nginx.conf`<br>`services/secrets.ts`<br>`config/typeorm.ops.ts` |
| **A03: Injection** | Critical | • 100% parameterized queries<br>• Centralized SQL (`queries/`)<br>• ESLint enforcement<br>• Input validation (Zod)<br>• HTML escaping | `queries/base.ts`<br>`.eslintrc.js`<br>`utils/sanitize.ts` |
| **A04: Insecure Design** | High | • Defense-in-depth<br>• Principle of least privilege<br>• Security by default<br>• Fail securely<br>• Trust boundaries | Architecture-wide |
| **A05: Security Misconfiguration** | High | • Helmet.js (CSP, HSTS)<br>• Secure defaults<br>• Server hardening<br>• Error handling<br>• Security headers | `app.ts`<br>`nginx.conf`<br>`middleware/error.ts` |
| **A06: Vulnerable Components** | High | • Dependency updates<br>• `yarn audit`<br>• Security patches<br>• Version pinning | `package.json`<br>`yarn.lock` |
| **A07: Auth Failures** | Critical | • Account lockout (5 attempts)<br>• Rate limiting (10/min)<br>• OTP for inactive users<br>• Strong password policy<br>• JWT with revocation | `services/accountSecurity.ts`<br>`services/otpService.ts`<br>`middleware/auth.ts` |
| **A08: Data Integrity Failures** | Medium | • HMAC-SHA256 signatures<br>• Certificate validation<br>• Checksum verification<br>• Immutable audit logs | `services/certificates.ts`<br>`deploy-staging.ps1` |
| **A09: Logging Failures** | Medium | • 30+ security events<br>• Request logging<br>• Audit trail (365 days)<br>• Correlation IDs<br>• Sensitive data redaction | `services/securityLogger.ts`<br>`middleware/logger.ts` |
| **A10: SSRF** | Medium | • URL protocol whitelist<br>• Internal IP blocking<br>• Request validation<br>• Network segmentation | `utils/sanitize.ts`<br>`UFW firewall` |

### Additional Threats

| Threat | Mitigation |
|--------|-----------|
| **DDoS** | • Nginx rate limiting (60/min)<br>• Express rate limiting (300/min)<br>• Fail2Ban banning<br>• Corporate IP whitelist<br>• Cloudflare (optional) |
| **Brute Force** | • Account lockout (5 attempts)<br>• Rate limiting (10/min for login)<br>• CAPTCHA (not implemented)<br>• IP-based detection |
| **Clickjacking** | • X-Frame-Options: DENY<br>• CSP frame-ancestors: 'none' |
| **MIME Sniffing** | • X-Content-Type-Options: nosniff<br>• Proper Content-Type headers |
| **Session Hijacking** | • httpOnly cookies<br>• Secure flag in production<br>• SameSite: lax<br>• Session age limit (5 days)<br>• Token revocation |
| **File Upload Exploits** | • Magic byte validation<br>• Content scanning<br>• Executable detection<br>• PDF security scan<br>• Size limits (10MB)<br>• Extension blocking (30+) |
| **Information Disclosure** | • Error handling (no stack traces)<br>• Unified error messages<br>• Security header stripping<br>• Sensitive data redaction in logs |

---

## Security Controls Matrix

### Preventive Controls

| Control | Purpose | Implementation |
|---------|---------|----------------|
| Authentication | Verify identity | JWT, bcrypt, SSO |
| Authorization | Control access | RBAC, ownership |
| Input Validation | Reject invalid data | Zod schemas, sanitization |
| Encryption | Protect confidentiality | TLS, AES-256, bcrypt |
| Firewall | Block unauthorized traffic | UFW, network rules |
| Rate Limiting | Prevent abuse | Nginx, Express |
| CSRF Tokens | Prevent cross-site requests | Cookie-based tokens |

### Detective Controls

| Control | Purpose | Implementation |
|---------|---------|----------------|
| Logging | Record events | Winston, Morgan |
| Audit Trail | Track changes | audit_log table |
| Monitoring | Detect anomalies | PM2, health checks |
| Intrusion Detection | Identify attacks | Fail2Ban |
| Alerts | Notify security team | Email, Slack |

### Corrective Controls

| Control | Purpose | Implementation |
|---------|---------|----------------|
| Account Lockout | Stop brute force | 5 attempts → 15 min ban |
| IP Banning | Block malicious IPs | Fail2Ban |
| Token Revocation | Invalidate sessions | revoked_tokens table |
| Backup Restore | Recover from loss | Daily backups |
| Incident Response | Handle breaches | Runbook (TBD) |

---

## Security Metrics

### Key Performance Indicators

| Metric | Target | Measurement |
|--------|--------|-------------|
| Mean Time to Detect (MTTD) | < 5 minutes | Log analysis, alerts |
| Mean Time to Respond (MTTR) | < 1 hour | Incident response time |
| Failed Login Rate | < 1% | LOGIN_FAILED / total logins |
| Account Lockout Rate | < 0.1% | ACCOUNT_LOCKED / total users |
| Rate Limit Hit Rate | < 5% | 429 responses / total requests |
| HTTPS Adoption | 100% | All traffic over TLS |
| Password Complexity | 100% | Policy enforcement |
| MFA Adoption | 100% (inactive users) | OTP required after 30 days |
| Patch Latency | < 30 days | Time from CVE to patch |
| Backup Success Rate | 100% | Successful daily backups |

---

## Compliance Mapping

### GDPR/POPIA

| Requirement | Implementation |
|-------------|----------------|
| Data Encryption | TLS 1.2+, AES-256, bcrypt |
| Access Logging | audit_log table (365 days) |
| Right to Erasure | Data deletion API |
| Data Portability | Data export API |
| Consent Tracking | User agreements logged |
| Breach Notification | Alert system + runbook |
| Privacy by Design | Security architecture |
| Data Minimization | Only necessary fields |

### PCI DSS (if applicable)

| Requirement | Implementation |
|-------------|----------------|
| 3.4 Cryptography | AES-256, TLS 1.2+ |
| 6.5 Secure Coding | SQL injection prevention, XSS, CSRF |
| 8.1 User Identity | JWT, bcrypt, MFA |
| 10.1 Audit Trails | Comprehensive logging |
| 11.2 Vulnerability Scans | Regular security audits |

---

## Conclusion

The NedAccess security architecture implements **defense-in-depth** with **7 distinct security layers**, providing comprehensive protection against the OWASP Top 10 and additional threats. Key strengths include:

✅ **Multi-layered defense** (network, application, data)  
✅ **Strong authentication** (JWT, SSO, MFA)  
✅ **Granular authorization** (RBAC, ownership, product scoping)  
✅ **Comprehensive encryption** (at rest and in transit)  
✅ **Extensive logging** (security events, audit trail)  
✅ **Proactive monitoring** (health checks, alerts)  
✅ **Compliance-ready** (GDPR/POPIA, PCI DSS)

---

**Document Version**: 1.0  
**Last Updated**: February 6, 2026  
**Maintained By**: NedAccess Security Team  
**Classification**: Internal Use Only
