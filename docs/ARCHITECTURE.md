# NedAccess Platform Architecture

## Overview

NedAccess is a customer onboarding, KYC, and application processing platform for Nedbank Namibia. The system is built using a modern web architecture with a React frontend, Node.js backend, MS SQL Server database, and various AWS services for document processing and storage.

**Last Updated**: February 6, 2026  
**Version**: 1.0

---

## Table of Contents

1. [High-Level Architecture](#high-level-architecture)
2. [Network Layer (Nginx)](#network-layer-nginx)
3. [Frontend Layer (React SPA)](#frontend-layer-react-spa)
4. [Backend Layer (Node.js API)](#backend-layer-nodejs-api)
5. [Database Layer (MS SQL Server)](#database-layer-ms-sql-server)
6. [Background Workers](#background-workers)
7. [External Services](#external-services)
8. [Data Flow Examples](#data-flow-examples)
9. [Deployment Architecture](#deployment-architecture)

---

## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                            INTERNET                                 │
└────────────────────────────┬────────────────────────────────────────┘
                             │
                             │ HTTPS (443)
                             │
┌────────────────────────────▼───────────────────────────────────────┐
│                      NGINX REVERSE PROXY                           │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │ • SSL/TLS Termination (TLS 1.2+)                             │  │
│  │ • Static File Serving (frontend assets)                      │  │
│  │ • API Proxying (/api/* → Backend)                            │  │
│  │ • Rate Limiting (60 req/min)                                 │  │
│  │ • Security Headers (HSTS, CSP, X-Frame-Options)              │  │
│  │ • Request Size Limits (25-50MB)                              │  │
│  │ • Gzip Compression                                           │  │
│  └──────────────────────────────────────────────────────────────┘  │
└──────────────────┬───────────────────────────┬─────────────────────┘
                   │                           │
        Static Assets (/)           API Requests (/api/*)
                   │                           │
                   │                           │ HTTP (internal)
                   │                           │
┌──────────────────▼───────────┐  ┌───────────▼─────────────────────┐
│    FRONTEND (React SPA)      │  │    BACKEND (Node.js API)        │
│  ┌────────────────────────┐  │  │  ┌────────────────────────────┐ │
│  │ • React 19             │  │  │  │ • Express.js               │ │
│  │ • Vite 7               │  │  │  │ • TypeScript               │ │
│  │ • Material-UI v6       │  │  │  │ • PM2 Cluster (2 instances)│ │
│  │ • React Router v7      │  │  │  │ • Port 4001                │ │
│  │ • TanStack Query       │  │  │  │ • JWT Authentication       │ │
│  │ • Axios API Client     │  │  │  │ • TypeORM                  │ │
│  │ • Port 3000 (serve)    │  │  │  │ • Winston Logging          │ │
│  └────────────────────────┘  │  │  └────────────────────────────┘ │
└──────────────────────────────┘  └───────────────┬─────────────────┘
                                                  │
                                                  │ TLS Connection
                                                  │ (mssql driver)
                                                  │
                      ┌───────────────────────────▼───────────────────┐
                      │    DATABASE (MS SQL Server)                   │
                      │  ┌────────────────────────────────────────┐   │
                      │  │ • On-Premise SQL Server                │   │
                      │  │ • TDE Encryption (optional)            │   │
                      │  │ • Port 1433                            │   │
                      │  │ • Automatic Backups                    │   │
                      │  │ • Connection Pooling                   │   │
                      │  └────────────────────────────────────────┘   │
                      └───────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                      BACKGROUND WORKERS                             │
│  ┌──────────────────────┐    ┌──────────────────────────────────┐   │
│  │  KYC Worker (PM2)    │    │  Textract Worker (PM2)           │   │
│  │  • Face Liveness     │    │  • AWS Textract OCR              │   │
│  │  • Document Verify   │    │  • Document Processing           │   │
│  │  • Bull Queue        │    │  • Bull Queue                    │   │
│  └──────────────────────┘    └──────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                      EXTERNAL SERVICES                              │
│  ┌────────────────┐  ┌────────────────┐  ┌────────────────────┐     │
│  │ AWS Rekognition│  │  AWS Textract  │  │  Keycloak (SSO)    │     │
│  │ • Face Liveness│  │  • OCR         │  │  • PayToday        │     │
│  └────────────────┘  └────────────────┘  └────────────────────┘     │
│  ┌────────────────┐  ┌────────────────┐  ┌────────────────────┐     │
│  │   AWS S3       │  │  Email Service │  │  SMS Service       │     │
│  │ • Doc Storage  │  │  • SendGrid    │  │  • Optional        │     │
│  └────────────────┘  └────────────────┘  └────────────────────┘     │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Network Layer (Nginx)

### Role
Nginx acts as the **reverse proxy** and **web server** for the entire platform. It's the single entry point for all external traffic.

### Responsibilities

#### 1. SSL/TLS Termination
- **Handles HTTPS connections** on port 443
- **Decrypts incoming traffic** using SSL certificates
- **Encrypts outgoing responses**
- **Enforces TLS 1.2+ only** (no TLS 1.0/1.1)
- **Implements Perfect Forward Secrecy** (ECDHE ciphers)
- **HTTP → HTTPS redirect** (301 permanent redirect on port 80)

**Configuration:**
```nginx
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers 'ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256...';
ssl_prefer_server_ciphers on;
```

#### 2. Static File Serving
- **Serves frontend SPA** from `/var/www/frontend-staging-static/`
- **Handles all static assets** (JS, CSS, images, fonts)
- **Implements caching** for performance:
  - Static assets (JS/CSS/images): 1 year cache
  - HTML files: No cache (for updates)
- **Gzip compression** for text files

**Configuration:**
```nginx
location / {
  root /var/www/frontend-staging-static;
  try_files $uri $uri/ /index.html;  # SPA fallback
  
  # Cache static assets
  location ~* \.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2)$ {
    expires 1y;
    add_header Cache-Control "public, immutable";
  }
}
```

#### 3. API Proxying
- **Proxies /api/* requests** to backend (127.0.0.1:4001)
- **Adds proxy headers** (X-Real-IP, X-Forwarded-For, X-Forwarded-Proto)
- **Handles timeouts** (60s connect, send, read)
- **Disables buffering** for real-time responses

**Configuration:**
```nginx
location /api/ {
  proxy_pass http://127.0.0.1:4001/;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  
  # Timeouts
  proxy_connect_timeout 60s;
  proxy_send_timeout 60s;
  proxy_read_timeout 60s;
}
```

#### 4. Rate Limiting
- **Global rate limit**: 60 requests/minute per IP
- **Burst allowance**: 10 requests
- **Zone storage**: 10MB in memory
- **Applied to /api/* routes**

**Configuration:**
```nginx
limit_req_zone $binary_remote_addr zone=general_limit:10m rate=60r/m;

location /api/ {
  limit_req zone=general_limit burst=10 nodelay;
}
```

#### 5. Security Headers
- **HSTS**: `Strict-Transport-Security: max-age=31536000`
- **X-Frame-Options**: `DENY` (clickjacking protection)
- **X-Content-Type-Options**: `nosniff` (MIME sniffing protection)
- **X-XSS-Protection**: `1; mode=block`
- **Referrer-Policy**: `strict-origin-when-cross-origin`

#### 6. Request Size Limits
- **Client body size**: 25-50MB (location-dependent)
- **Protects against**: Large payload DoS attacks
- **Coordinates with**: Backend file upload limits (10MB)

### Traffic Flow

```
Browser → Nginx (443/HTTPS)
  ├─ Static files (/) → Serve from disk → Browser
  └─ API requests (/api/*) → Proxy to Backend (4001/HTTP) → Database
```

---

## Frontend Layer (React SPA)

### Technology Stack

```javascript
{
  "framework": "React 19",
  "buildTool": "Vite 7",
  "uiLibrary": "Material-UI (MUI) v6",
  "routing": "React Router v7",
  "stateManagement": "TanStack Query (React Query)",
  "httpClient": "Axios",
  "language": "TypeScript",
  "serving": "serve (via PM2)"
}
```

### Architecture Pattern

**Single Page Application (SPA)**:
- Client-side routing (no page reloads)
- All routes handled by React Router
- HTML5 History API for clean URLs
- Server sends same `index.html` for all routes
- Nginx `try_files $uri /index.html` for SPA fallback

### Directory Structure

```
frontend/src/
├── app/
│   ├── auth.tsx              # Route guards (RequireAuth, RequireAdmin, etc.)
│   └── router.tsx            # Route definitions
├── pages/                    # Page components
│   ├── LoginPage.tsx
│   ├── UnifiedApplicationFormPage.tsx
│   ├── AgentApplicationWizardPage.tsx
│   └── ...
├── components/               # Reusable components
│   ├── FormBuilder/
│   ├── DocumentViewer/
│   └── ...
├── lib/
│   ├── api.ts               # Axios instance
│   ├── permissions.ts       # Permission helpers
│   └── utils.ts
├── hooks/                   # Custom React hooks
│   ├── useAuth.ts
│   ├── useApplication.ts
│   └── ...
└── contexts/                # React contexts
    └── AuthContext.tsx
```

### Key Features

#### 1. API Communication

**Axios Instance** (`lib/api.ts`):
```typescript
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,  // https://nedaccess.today.com.na/api
  withCredentials: true,                   // Send cookies
  timeout: 30000,                          // 30s timeout
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor (add CSRF token)
api.interceptors.request.use((config) => {
  const csrfToken = Cookies.get('XSRF-TOKEN');
  if (csrfToken) {
    config.headers['X-CSRF-Token'] = csrfToken;
  }
  return config;
});

// Response interceptor (handle 401)
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);
```

#### 2. State Management

**TanStack Query** (React Query):
```typescript
// Fetch applications
const { data: applications, isLoading } = useQuery({
  queryKey: ['applications', { status, page }],
  queryFn: async () => {
    const response = await api.get('/applications', {
      params: { status, page, limit: 20 }
    });
    return response.data;
  },
  staleTime: 5 * 60 * 1000,  // 5 minutes
  cacheTime: 10 * 60 * 1000   // 10 minutes
});

// Create application
const mutation = useMutation({
  mutationFn: async (data) => {
    return await api.post('/applications', data);
  },
  onSuccess: () => {
    queryClient.invalidateQueries(['applications']);
  }
});
```

#### 3. Authentication Flow

```typescript
// Check session
const { data: session } = useQuery({
  queryKey: ['session'],
  queryFn: async () => {
    const res = await api.get('/auth/session');
    return res.data;
  },
  retry: false,
  staleTime: Infinity
});

// Login
const login = async (email: string, password: string) => {
  const response = await api.post('/auth/login', { email, password });
  queryClient.setQueryData(['session'], response.data);
};

// Logout
const logout = async () => {
  await api.post('/auth/logout');
  queryClient.clear();
  window.location.href = '/login';
};
```

#### 4. Route Guards

**RequireAuth** (enforce authentication):
```typescript
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { data: session, isLoading } = useQuery(['session']);
  
  if (isLoading) return <LoadingSpinner />;
  if (!session) return <Navigate to="/login" />;
  
  return <>{children}</>;
}
```

**RequireRole** (enforce authorization):
```typescript
function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { data: session } = useQuery(['session']);
  
  if (!isAdmin(session?.user)) {
    return <Navigate to="/" />;
  }
  
  return <>{children}</>;
}
```

### Build & Deployment

**Development**:
```bash
cd frontend
yarn dev  # Vite dev server on http://localhost:5173
```

**Production Build**:
```bash
yarn build  # Creates frontend/dist/ folder
```

**Serving** (via PM2):
```javascript
{
  name: 'frontend-staging',
  script: 'serve',
  args: '-s dist -l 3000',  # Serve static files on port 3000
  cwd: '/var/www/frontend-staging/current'
}
```

**Nginx Static Copy**:
```bash
rsync -a dist/ /var/www/frontend-staging-static/
```

### Performance Optimizations

- **Code splitting**: Automatic via Vite
- **Lazy loading**: Routes loaded on demand
- **Asset optimization**: Images optimized, fonts subset
- **Caching**: Static assets cached for 1 year
- **Compression**: Gzip compression via nginx
- **Prefetching**: TanStack Query prefetches data

---

## Backend Layer (Node.js API)

### Technology Stack

```javascript
{
  "runtime": "Node.js 20+",
  "framework": "Express.js",
  "language": "TypeScript",
  "orm": "TypeORM",
  "database": "mssql (MS SQL Server driver)",
  "processManager": "PM2 (cluster mode)",
  "logger": "Winston",
  "validation": "Zod",
  "authentication": "JWT (jsonwebtoken)",
  "queue": "Bull (Redis-backed)"
}
```

### Architecture Pattern

**RESTful API** with:
- Resource-based routes (`/applications`, `/documents`, `/users`)
- HTTP methods (GET, POST, PUT, PATCH, DELETE)
- JSON request/response
- JWT authentication
- Role-based authorization

### Directory Structure

```
backend/src/
├── server.ts                # Express app entry point
├── app.ts                   # Express configuration
├── config/
│   ├── typeorm.ops.ts       # Database connection (OPS)
│   ├── typeorm.logs.ts      # Database connection (Logs)
│   ├── logger.ts            # Winston logger
│   └── env.ts               # Environment variables
├── routes/                  # API endpoints
│   ├── auth.ts              # /auth/*
│   ├── applications.ts      # /applications/*
│   ├── documents.ts         # /documents/*
│   ├── kyc.ts               # /kyc/*
│   ├── users.ts             # /users/*
│   ├── admin/               # Admin routes
│   │   ├── apiKeys.ts
│   │   └── users.ts
│   └── ...
├── queries/                 # Centralized SQL queries
│   ├── base.ts              # runQuery(), withTransaction()
│   ├── users.ts
│   ├── applications.ts
│   ├── documents.ts
│   └── ...
├── services/                # Business logic
│   ├── jwt.ts               # JWT generation/verification
│   ├── passwordValidation.ts
│   ├── keycloak.ts          # SSO integration
│   ├── workflow.ts          # Application workflow
│   ├── certificates.ts      # Certificate generation
│   └── ...
├── middleware/              # Express middleware
│   ├── auth.ts              # requireAuth, requireRole
│   ├── csrf.ts              # CSRF protection
│   ├── rateLimit.ts         # Rate limiting
│   ├── logger.ts            # Request logging
│   ├── error.ts             # Error handling
│   └── ...
├── entities/                # TypeORM entities (unused for queries)
│   ├── User.ts
│   ├── Application.ts
│   └── ...
├── migrations/              # Database migrations
│   └── *.ts
├── workers/                 # Background workers
│   ├── kycWorker.ts         # KYC processing
│   └── textractWorker.ts   # Textract OCR
├── utils/                   # Utility functions
│   ├── sanitize.ts
│   ├── fileValidation.ts
│   └── ...
└── scripts/                 # One-off scripts
    └── seedSignatureTemplates.ts
```

### Core Components

#### 1. Express Application Setup

**Main Configuration** (`app.ts`):
```typescript
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';

const app = express();

// Security middleware
app.use(helmet({ /* CSP, HSTS, etc. */ }));
app.use(cors({ origin: corsOrigins, credentials: true }));

// Body parsing
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Cookie parsing
app.use(cookieParser());

// Request logging
app.use(requestLogger);

// CSRF protection
app.use(conditionalCsrfProtection);

// Routes
app.use('/auth', authRoutes);
app.use('/applications', requireAuth, applicationsRoutes);
app.use('/documents', requireAuth, documentsRoutes);
// ... more routes

// Error handling
app.use(errorHandler);

export default app;
```

**Server Start** (`server.ts`):
```typescript
import app from './app';
import { AppDataSource } from './config/typeorm.ops';

async function start() {
  // Initialize database connection
  await AppDataSource.initialize();
  console.log('Database connected');
  
  // Start HTTP server
  const PORT = process.env.PORT || 4001;
  const HOST = process.env.HOST || '0.0.0.0';
  
  app.listen(PORT, HOST, () => {
    console.log(`Backend listening on ${HOST}:${PORT}`);
  });
}

start();
```

#### 2. Database Access Pattern

**Centralized Queries** (enforced by ESLint):

All SQL queries in `queries/` directory:
```typescript
// queries/applications.ts
export async function getApplicationById(id: number): Promise<Application> {
  const results = await runQuery<Application[]>(
    'SELECT * FROM applications WHERE id = @0',
    [id]
  );
  return results[0];
}

export async function createApplication(data: ApplicationData): Promise<number> {
  const result = await runQuery(
    `INSERT INTO applications (user_id, product_id, status, answers, created_at)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, GETDATE())`,
    [data.userId, data.productId, 'draft', JSON.stringify(data.answers)]
  );
  return result[0].id;
}
```

**Transaction Support**:
```typescript
import { withTransaction } from './base';

export async function submitApplication(applicationId: number): Promise<void> {
  await withTransaction(async (manager) => {
    // Update application status
    await manager.query(
      'UPDATE applications SET status = @0, submitted_at = GETDATE() WHERE id = @1',
      ['submitted', applicationId]
    );
    
    // Create workflow history entry
    await manager.query(
      'INSERT INTO application_history (application_id, status, created_at) VALUES (@0, @1, GETDATE())',
      [applicationId, 'submitted']
    );
  });
}
```

#### 3. Authentication Middleware

**requireAuth**:
```typescript
export async function requireAuth(req, res, next) {
  try {
    // Extract token from cookie or header
    let token = req.cookies.accessToken;
    if (!token) {
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        token = authHeader.substring(7);
      }
    }
    
    if (!token) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Verify token
    const decoded = verifyAccessToken(token);
    
    // Check revocation
    if (await isTokenRevoked(token)) {
      return res.status(401).json({ error: 'token_revoked' });
    }
    
    // Check session age
    const sessionAge = Date.now() - (decoded.sessionCreatedAt * 1000);
    if (sessionAge > 5 * 24 * 60 * 60 * 1000) {  // 5 days
      return res.status(401).json({ error: 'session_expired' });
    }
    
    // Attach user to request
    req.user = { id: decoded.sub, roles: decoded.roles };
    next();
  } catch (error) {
    return res.status(401).json({ error: 'unauthorized' });
  }
}
```

**requireRole**:
```typescript
export function requireRole(...allowedRoles: string[]) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    const hasRole = req.user.roles.some(role => allowedRoles.includes(role));
    
    if (!hasRole) {
      await logSecurityEvent('FORBIDDEN_ACCESS', {
        userId: req.user.id,
        requiredRoles: allowedRoles,
        userRoles: req.user.roles
      });
      return res.status(403).json({ error: 'forbidden' });
    }
    
    next();
  };
}
```

#### 4. Route Example

**Application Routes** (`routes/applications.ts`):
```typescript
import express from 'express';
import { requireAuth, requireRole, requireOwnerOrRole } from '../middleware/auth';
import { applications as QApplications } from '../queries';

const router = express.Router();

// List applications (admin/ops only)
router.get('/', 
  requireAuth,
  requireRole('admin', 'ops'),
  async (req, res) => {
    try {
      const { status, page = 1, limit = 20 } = req.query;
      
      const applications = await QApplications.listApplications({
        status,
        page: parseInt(page as string),
        limit: parseInt(limit as string)
      });
      
      res.json({ applications });
    } catch (error) {
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// Get single application (owner or admin/ops)
router.get('/:id',
  requireAuth,
  requireOwnerOrRole('ops'),
  async (req, res) => {
    try {
      const application = await QApplications.getApplicationById(
        parseInt(req.params.id)
      );
      
      res.json({ application });
    } catch (error) {
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

// Create application
router.post('/',
  requireAuth,
  async (req, res) => {
    try {
      const applicationId = await QApplications.createApplication({
        userId: req.user!.id,
        productId: req.body.productId,
        answers: req.body.answers
      });
      
      res.status(201).json({ applicationId });
    } catch (error) {
      res.status(500).json({ error: 'internal_error' });
    }
  }
);

export default router;
```

### PM2 Process Management

**Cluster Mode** (2 instances):
```javascript
{
  name: 'backend-staging',
  script: './dist/server.js',
  instances: 2,              // 2 Node.js processes
  exec_mode: 'cluster',      // Load balanced
  env: {
    NODE_ENV: 'production',
    HOST: '0.0.0.0',         // Listen on all interfaces
    PORT: 4001
  },
  max_memory_restart: '500M',
  min_uptime: '10s',
  max_restarts: 10,
  autorestart: true
}
```

**Benefits**:
- Load balancing across 2 CPU cores
- Zero-downtime reloads (`pm2 reload`)
- Automatic restart on crash
- Process monitoring

**Commands**:
```bash
pm2 start ecosystem.config.js
pm2 status
pm2 logs backend-staging
pm2 reload backend-staging  # Zero-downtime reload
```

---

## Database Layer (MS SQL Server)

### Database Overview

**Technology**: Microsoft SQL Server (Azure SQL or On-Premise)  
**Driver**: `mssql` (Node.js driver for MS SQL Server)  
**ORM**: TypeORM (primarily for migrations, not queries)  
**Connection**: TLS-encrypted connection pool

### Connection Configuration

```typescript
// config/typeorm.ops.ts
import { DataSource } from 'typeorm';

export const AppDataSource = new DataSource({
  type: 'mssql',
  host: process.env.OPS_DB_HOST,
  port: parseInt(process.env.OPS_DB_PORT || '1433'),
  username: process.env.OPS_DB_USER,
  password: process.env.OPS_DB_PASSWORD,
  database: process.env.OPS_DB_NAME,
  extra: {
    options: {
      encrypt: true,                    // TLS encryption
      trustServerCertificate: false,    // Validate cert in production
      enableArithAbort: true,
      connectionTimeout: 30000,         // 30s
      requestTimeout: 30000
    },
    pool: {
      max: 10,                          // Max 10 connections
      min: 2,                           // Min 2 connections
      idleTimeoutMillis: 30000
    }
  },
  migrations: ['dist/migrations/*.js'],
  synchronize: false,                   // Never auto-sync in production
  logging: process.env.NODE_ENV !== 'production'
});
```

### Database Schema

#### Core Tables

**users**:
```sql
CREATE TABLE users (
  id INT IDENTITY(1,1) PRIMARY KEY,
  email NVARCHAR(255) NOT NULL UNIQUE,
  password_hash NVARCHAR(255),          -- NULL for SSO users
  first_name NVARCHAR(100),
  last_name NVARCHAR(100),
  cell_phone NVARCHAR(20),
  id_number NVARCHAR(20),
  roles NVARCHAR(500),                  -- JSON array
  email_verified BIT DEFAULT 0,
  is_active BIT DEFAULT 1,
  kyc_status NVARCHAR(50),
  last_login DATETIME2,
  failed_login_attempts INT DEFAULT 0,
  locked_until DATETIME2,
  paytoday_user_id NVARCHAR(255),       -- Keycloak sub
  created_at DATETIME2 DEFAULT GETDATE(),
  updated_at DATETIME2 DEFAULT GETDATE()
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_paytoday_user_id ON users(paytoday_user_id);
```

**applications**:
```sql
CREATE TABLE applications (
  id INT IDENTITY(1,1) PRIMARY KEY,
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  status NVARCHAR(50) NOT NULL,         -- draft, submitted, approved, rejected
  reference NVARCHAR(50),               -- Unique reference number
  answers TEXT,                         -- JSON form answers
  created_by_agent_id INT,              -- If created by agent
  submitted_at DATETIME2,
  approved_at DATETIME2,
  rejected_at DATETIME2,
  rejection_reason TEXT,
  created_at DATETIME2 DEFAULT GETDATE(),
  updated_at DATETIME2 DEFAULT GETDATE(),
  
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (created_by_agent_id) REFERENCES users(id)
);

CREATE INDEX idx_applications_user_id ON applications(user_id);
CREATE INDEX idx_applications_status ON applications(status);
CREATE INDEX idx_applications_reference ON applications(reference);
```

**kyc_documents**:
```sql
CREATE TABLE kyc_documents (
  id INT IDENTITY(1,1) PRIMARY KEY,
  user_id INT NOT NULL,
  kyc_session_id INT,
  file_name NVARCHAR(255),
  mime_type VARCHAR(100),
  file_size INT,
  file_content VARBINARY(MAX),          -- Binary document storage
  document_type NVARCHAR(50),           -- ID, proof_of_residence, etc.
  uploaded_at DATETIME2 DEFAULT GETDATE(),
  
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id)
);

CREATE INDEX idx_kyc_documents_user_id ON kyc_documents(user_id);
```

**audit_log**:
```sql
CREATE TABLE audit_log (
  id INT IDENTITY(1,1) PRIMARY KEY,
  event_type VARCHAR(100) NOT NULL,
  user_id INT,
  ip_address VARCHAR(50),
  user_agent TEXT,
  path VARCHAR(500),
  method VARCHAR(10),
  reason VARCHAR(500),
  metadata TEXT,                        -- JSON additional data
  created_at DATETIME2 DEFAULT GETDATE(),
  
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX idx_audit_log_event_type ON audit_log(event_type);
CREATE INDEX idx_audit_log_user_id ON audit_log(user_id);
CREATE INDEX idx_audit_log_created_at ON audit_log(created_at);
```

### Connection Pooling

**Pool Configuration**:
- **Max connections**: 10
- **Min connections**: 2
- **Idle timeout**: 30 seconds
- **Connection timeout**: 30 seconds
- **Request timeout**: 30 seconds

**Pool Benefits**:
- Reuse database connections
- Avoid connection overhead
- Handle concurrent requests efficiently
- Automatic connection management

### Query Execution

**Direct Query Execution**:
```typescript
const result = await AppDataSource.query(
  'SELECT * FROM users WHERE id = @0',
  [userId]
);
```

**Transaction Support**:
```typescript
await AppDataSource.transaction(async (manager) => {
  await manager.query('UPDATE users SET ...');
  await manager.query('INSERT INTO audit_log ...');
});
```

### Migrations

**Location**: `backend/src/migrations/`

**Create Migration**:
```bash
yarn typeorm migration:create src/migrations/AddKycStatusToUsers
```

**Run Migrations**:
```bash
yarn typeorm migration:run
```

**Migration Example**:
```typescript
export class AddKycStatusToUsers1704672000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users 
      ADD kyc_status NVARCHAR(50)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users 
      DROP COLUMN kyc_status
    `);
  }
}
```

### Backup Strategy

**Automated Backups**:
- **Full backup**: Daily at 2 AM
- **Transaction log**: Hourly
- **Retention**: 30 days on-site, 90 days off-site

**Backup Script**:
```sql
BACKUP DATABASE NedAccessDB
TO DISK = '/backups/nedaccess_full_$(Date).bak'
WITH FORMAT, COMPRESSION, STATS = 10;
```

---

## Background Workers

### Overview

Background workers handle **asynchronous, long-running tasks** that shouldn't block API requests:
- KYC document verification
- AWS Textract OCR processing
- Email sending
- Report generation

### Technology

**Bull Queue** (Redis-backed job queue):
- Reliable job processing
- Automatic retry with exponential backoff
- Job prioritization
- Concurrent processing
- Progress tracking

### Worker 1: KYC Worker

**Process**: `kyc-worker-staging` (PM2)  
**Location**: `backend/src/workers/kycWorker.ts`

**Responsibilities**:
- **Face liveness detection** (AWS Rekognition)
- **Document verification**
- **Identity extraction**
- **Fraud detection**

**Job Flow**:
```
User uploads selfie → API creates job → Queue → KYC Worker
  ↓
AWS Rekognition Face Liveness
  ↓
Liveness result stored in DB
  ↓
Update KYC session status
  ↓
Notify user (optional)
```

**Implementation**:
```typescript
// workers/kycWorker.ts
import Bull from 'bull';
import { startFaceLivenessSession, checkLivenessResult } from '../services/rekognition';

const kycQueue = new Bull('kyc', {
  redis: {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT || '6379')
  }
});

kycQueue.process('face-liveness', async (job) => {
  const { sessionId, userId } = job.data;
  
  try {
    // Start liveness session with AWS Rekognition
    const result = await startFaceLivenessSession(sessionId);
    
    // Store result
    await updateKycSession(sessionId, {
      liveness_status: result.status,
      liveness_confidence: result.confidence,
      processed_at: new Date()
    });
    
    // Update job progress
    job.progress(100);
    
    return { success: true, result };
  } catch (error) {
    logger.error('KYC processing failed', { error, sessionId });
    throw error;  // Will trigger retry
  }
});

kycQueue.on('completed', (job, result) => {
  logger.info('KYC job completed', { jobId: job.id, result });
});

kycQueue.on('failed', (job, err) => {
  logger.error('KYC job failed', { jobId: job.id, error: err });
});
```

**Adding Jobs**:
```typescript
// In API route
await kycQueue.add('face-liveness', {
  sessionId: kycSession.id,
  userId: req.user!.id
}, {
  attempts: 3,                  // Retry up to 3 times
  backoff: {
    type: 'exponential',
    delay: 2000                 // 2s, 4s, 8s
  },
  removeOnComplete: true,       // Clean up after success
  removeOnFail: false           // Keep failed jobs for debugging
});
```

### Worker 2: Textract Worker

**Process**: `textract-worker-staging` (PM2)  
**Location**: `backend/src/workers/textractWorker.ts`

**Responsibilities**:
- **OCR document processing** (AWS Textract)
- **Text extraction**
- **Form field detection**
- **Table extraction**

**Job Flow**:
```
User uploads document → API creates job → Queue → Textract Worker
  ↓
Upload to S3 (temporary)
  ↓
AWS Textract AnalyzeDocument
  ↓
Extract text and fields
  ↓
Store extracted data in DB
  ↓
Delete from S3
  ↓
Update document status
```

**Implementation**:
```typescript
// workers/textractWorker.ts
import Bull from 'bull';
import { TextractClient, AnalyzeDocumentCommand } from '@aws-sdk/client-textract';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const textractQueue = new Bull('textract', {
  redis: { /* ... */ }
});

textractQueue.process('analyze-document', async (job) => {
  const { documentId, documentBuffer, mimeType } = job.data;
  
  try {
    // Upload to S3 temporarily
    const s3Key = `textract-processing/${documentId}.pdf`;
    await s3Client.send(new PutObjectCommand({
      Bucket: process.env.AWS_TEXTRACT_S3_BUCKET,
      Key: s3Key,
      Body: documentBuffer,
      ContentType: mimeType
    }));
    
    job.progress(30);
    
    // Analyze with Textract
    const response = await textractClient.send(new AnalyzeDocumentCommand({
      Document: {
        S3Object: {
          Bucket: process.env.AWS_TEXTRACT_S3_BUCKET,
          Name: s3Key
        }
      },
      FeatureTypes: ['FORMS', 'TABLES']
    }));
    
    job.progress(70);
    
    // Extract text and fields
    const extractedData = parseTextractResponse(response);
    
    // Store in database
    await updateDocument(documentId, {
      extracted_text: extractedData.text,
      extracted_fields: JSON.stringify(extractedData.fields),
      ocr_status: 'completed'
    });
    
    // Delete from S3
    await s3Client.send(new DeleteObjectCommand({
      Bucket: process.env.AWS_TEXTRACT_S3_BUCKET,
      Key: s3Key
    }));
    
    job.progress(100);
    
    return { success: true, extractedData };
  } catch (error) {
    logger.error('Textract processing failed', { error, documentId });
    throw error;
  }
});
```

### PM2 Configuration

```javascript
{
  apps: [
    {
      name: 'kyc-worker-staging',
      script: './dist/workers/kycWorker.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production'
      },
      max_memory_restart: '300M'
    },
    {
      name: 'textract-worker-staging',
      script: './dist/workers/textractWorker.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production'
      },
      max_memory_restart: '300M'
    }
  ]
}
```

---

## External Services

### 1. AWS Services

#### AWS Rekognition (Face Liveness)

**Purpose**: Verify user identity via facial liveness detection

**Flow**:
```
Frontend → Backend → AWS Rekognition
  ↓
Create liveness session
  ↓
Frontend uses session ID → Amplify UI component
  ↓
User performs liveness check (look at camera, turn head)
  ↓
Rekognition returns confidence score
  ↓
Backend stores result
```

**API Calls**:
```typescript
import { RekognitionClient, CreateFaceLivenessSessionCommand } from '@aws-sdk/client-rekognition';

const rekognitionClient = new RekognitionClient({
  region: 'af-south-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!
  }
});

// Create session
const response = await rekognitionClient.send(
  new CreateFaceLivenessSessionCommand({
    Settings: {
      OutputConfig: {
        S3Bucket: process.env.LIVENESS_S3_BUCKET,
        S3KeyPrefix: `liveness/${userId}/`
      }
    }
  })
);

// Returns: { SessionId: 'xxx-xxx-xxx' }
```

#### AWS Textract (OCR)

**Purpose**: Extract text and data from uploaded documents

**Document Types Processed**:
- National ID cards
- Passports
- Bank statements
- Proof of residence documents

**API Calls**:
```typescript
import { TextractClient, AnalyzeDocumentCommand } from '@aws-sdk/client-textract';

const textractClient = new TextractClient({
  region: 'af-south-1',
  credentials: { /* ... */ }
});

const response = await textractClient.send(
  new AnalyzeDocumentCommand({
    Document: {
      S3Object: {
        Bucket: 'nedaccess-documents',
        Name: 'documents/12345.pdf'
      }
    },
    FeatureTypes: ['FORMS', 'TABLES', 'SIGNATURES']
  })
);

// Extract text
const extractedText = response.Blocks
  .filter(block => block.BlockType === 'LINE')
  .map(block => block.Text)
  .join('\n');
```

#### AWS S3 (Document Storage)

**Purpose**: Temporary storage for Textract processing

**Bucket**: `nedaccess-textract` (configurable)  
**Lifecycle Policy**: Auto-delete after 7 days

**Usage**:
```typescript
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const s3Client = new S3Client({
  region: 'af-south-1',
  credentials: { /* ... */ }
});

// Upload
await s3Client.send(new PutObjectCommand({
  Bucket: 'nedaccess-textract',
  Key: `textract-processing/${documentId}.pdf`,
  Body: documentBuffer,
  ServerSideEncryption: 'AES256'
}));
```

### 2. Keycloak (SSO)

**Purpose**: PayToday SSO integration for authentication

**Protocol**: OAuth2 Resource Owner Password Credentials (ROPC)

**Flow**:
```
User enters PayToday credentials
  ↓
Backend → Keycloak token endpoint
  ↓
Keycloak validates credentials
  ↓
Returns access token + user info
  ↓
Backend creates/updates local user
  ↓
Issues NedAccess JWT tokens
  ↓
User authenticated in NedAccess
```

**Configuration**:
```typescript
const KEYCLOAK_BASE_URL = process.env.KEYCLOAK_BASE_URL;
const KEYCLOAK_REALM = process.env.KEYCLOAK_REALM;
const KEYCLOAK_CLIENT_ID = process.env.KEYCLOAK_FRONTEND_CLIENT_ID;
const KEYCLOAK_CLIENT_SECRET = process.env.KEYCLOAK_FRONTEND_CLIENT_SECRET;
```

**Token Exchange**:
```typescript
const response = await axios.post(
  `${KEYCLOAK_BASE_URL}/realms/${KEYCLOAK_REALM}/protocol/openid-connect/token`,
  new URLSearchParams({
    grant_type: 'password',
    client_id: KEYCLOAK_CLIENT_ID,
    client_secret: KEYCLOAK_CLIENT_SECRET,
    username: email,
    password: password,
    scope: 'openid profile email'
  }),
  {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 10000
  }
);

const { access_token } = response.data;

// Get user info
const userInfo = await axios.get(
  `${KEYCLOAK_BASE_URL}/realms/${KEYCLOAK_REALM}/protocol/openid-connect/userinfo`,
  {
    headers: { Authorization: `Bearer ${access_token}` }
  }
);

// Returns: { sub, email, email_verified, given_name, family_name }
```

### 3. Email Service (SendGrid)

**Purpose**: Transactional emails

**Email Types**:
- Welcome emails
- Password reset
- Email verification
- Application status updates
- OTP codes
- Application approval/rejection notifications
- KYC completion emails
- Agent notifications

**Configuration**:
```typescript
const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY;
const SENDGRID_FROM_EMAIL = process.env.SENDGRID_FROM_EMAIL;
const SENDGRID_FROM_NAME = process.env.SENDGRID_FROM_NAME;
```

**Implementation** (`services/mailer.ts`):
```typescript
import sgMail from '@sendgrid/mail';

// Initialize SendGrid
sgMail.setApiKey(SENDGRID_API_KEY);

// Send email
async function sendEmail(options: EmailOptions): Promise<void> {
  const msg = {
    to: options.to,
    from: {
      email: SENDGRID_FROM_EMAIL,
      name: SENDGRID_FROM_NAME || 'NedAccess'
    },
    subject: options.subject,
    text: options.text,
    html: options.html
  };
  
  await sgMail.send(msg);
}
```

**Email Templates** (`services/emailTemplates.ts`):
- Uses Handlebars (`.hbs`) templates
- Templates stored in `src/services/emailservices/emails/`
- Layout wrapper: `src/services/emailservices/template.hbs`
- Dynamic data injection for personalization

**Example Email**:
```typescript
import { sendEmailVerification } from '../services/email';

await sendEmailVerification(user.email, verificationToken);

// This uses a Handlebars template with dynamic data:
// - User name
// - Verification link
// - Token expiration time
```

**Database-Backed Credentials**:
Credentials can be stored in `email_credentials` table for multi-tenant or dynamic configuration:
```sql
CREATE TABLE email_credentials (
  id INT IDENTITY(1,1) PRIMARY KEY,
  provider NVARCHAR(50) DEFAULT 'sendgrid',
  api_key TEXT NOT NULL,      -- Encrypted with AES-256-GCM
  from_email NVARCHAR(255),
  from_name NVARCHAR(255),
  is_active BIT DEFAULT 1
);
```

### 4. SMS Service (Optional)

**Purpose**: OTP delivery, notifications

**Provider**: Configurable (Twilio, AWS SNS, etc.)

---

## Data Flow Examples

### Example 1: User Login (Local Auth)

```
┌─────────┐
│ Browser │
└────┬────┘
     │ 1. POST /auth/login { email, password }
     ▼
┌─────────────┐
│   Nginx     │ 2. Proxy to backend
└──────┬──────┘
       │
       ▼
┌──────────────────────────────────────┐
│          Backend API                 │
│  ┌───────────────────────────────┐  │
│  │ 3. Validate email/password    │  │
│  │    - Query users table        │◄─┼────┐
│  │    - bcrypt.compare()         │  │    │
│  └───────────────────────────────┘  │    │
│  ┌───────────────────────────────┐  │    │
│  │ 4. Check account status       │  │    │
│  │    - Not locked               │  │    │
│  │    - Email verified           │  │    │
│  └───────────────────────────────┘  │    │
│  ┌───────────────────────────────┐  │    │
│  │ 5. Generate JWT tokens        │  │    │
│  │    - Access token (1h)        │  │    │
│  │    - Refresh token (5d)       │  │    │
│  └───────────────────────────────┘  │    │
│  ┌───────────────────────────────┐  │    │
│  │ 6. Set httpOnly cookies       │  │    │
│  │    - accessToken              │  │    │
│  │    - refreshToken             │  │    │
│  └───────────────────────────────┘  │    │
│  ┌───────────────────────────────┐  │    │
│  │ 7. Log security event         │  │    │
│  │    - LOGIN_SUCCESS            │──┼────┤
│  └───────────────────────────────┘  │    │
└──────────────┬───────────────────────┘    │
               │                            │
               ▼                            │
          ┌─────────┐                       │
          │ Browser │                       │
          │ Cookies │                       │
          └─────────┘                       │
                                            │
                                            ▼
                                    ┌──────────────┐
                                    │  Database    │
                                    │  ┌────────┐  │
                                    │  │ users  │  │
                                    │  └────────┘  │
                                    │  ┌──────────┐│
                                    │  │audit_log ││
                                    │  └──────────┘│
                                    └──────────────┘
```

### Example 2: Create Application

```
┌─────────┐
│  User   │
└────┬────┘
     │ 1. Fill form in UI
     │ 2. Click "Submit"
     ▼
┌──────────────┐
│   Frontend   │
│ ┌──────────┐ │
│ │ Validate │ │  3. Client-side validation
│ │  Form    │ │     - Required fields
│ └──────────┘ │     - Data types
└──────┬───────┘
       │ 4. POST /api/applications
       │    { productId, answers: {...} }
       │    Cookie: accessToken=...
       ▼
┌─────────┐
│  Nginx  │  5. Proxy to backend
└────┬────┘     Add X-Real-IP, X-Forwarded-For
     │
     ▼
┌────────────────────────────────────────────────┐
│              Backend API                       │
│  ┌──────────────────────────────────────────┐ │
│  │ 6. requireAuth middleware                │ │
│  │    - Verify JWT token                    │ │
│  │    - Check revocation                    │ │
│  │    - Attach req.user                     │ │
│  └──────────────────────────────────────────┘ │
│  ┌──────────────────────────────────────────┐ │
│  │ 7. Validate request body (Zod)           │ │
│  │    - productId: number                   │ │
│  │    - answers: object                     │ │
│  └──────────────────────────────────────────┘ │
│  ┌──────────────────────────────────────────┐ │
│  │ 8. Validate answers against form schema │◄├──┐
│  │    - Check field keys exist              │ │  │
│  │    - Max 200 fields                      │ │  │
│  └──────────────────────────────────────────┘ │  │
│  ┌──────────────────────────────────────────┐ │  │
│  │ 9. Create application record             │──┼──┤
│  │    INSERT INTO applications...           │ │  │
│  │    - user_id: req.user.id                │ │  │
│  │    - product_id: body.productId          │ │  │
│  │    - status: 'draft'                     │ │  │
│  │    - answers: JSON                       │ │  │
│  └──────────────────────────────────────────┘ │  │
│  ┌──────────────────────────────────────────┐ │  │
│  │ 10. Log security event                   │──┼──┤
│  │     - APPLICATION_CREATED                │ │  │
│  └──────────────────────────────────────────┘ │  │
│  ┌──────────────────────────────────────────┐ │  │
│  │ 11. Return response                      │ │  │
│  │     { applicationId: 123 }               │ │  │
│  └──────────────────────────────────────────┘ │  │
└────────────────┬───────────────────────────────┘  │
                 │                                   │
                 ▼                                   ▼
          ┌──────────┐                      ┌──────────────┐
          │ Frontend │                      │   Database   │
          │  Updates │                      │              │
          │  State   │                      │ applications │
          └──────────┘                      │  audit_log   │
                                            │   products   │
                                            └──────────────┘
```

### Example 3: Document Upload with KYC Processing

```
┌────────┐
│  User  │
└────┬───┘
     │ 1. Select file (ID document)
     │ 2. Click "Upload"
     ▼
┌──────────────┐
│   Frontend   │
│ ┌──────────┐ │
│ │ Validate │ │  3. Check file size (<10MB)
│ │  File    │ │     Check file type
│ └──────────┘ │
└──────┬───────┘
       │ 4. POST /api/uploads
       │    FormData: file=...
       │    Cookie: accessToken=...
       ▼
┌─────────┐
│  Nginx  │  5. Proxy to backend
└────┬────┘     (client_max_body_size check)
     │
     ▼
┌───────────────────────────────────────────────────┐
│              Backend API                          │
│  ┌─────────────────────────────────────────────┐ │
│  │ 6. requireAuth + upload.single('file')      │ │
│  │    - Multer parses multipart/form-data     │ │
│  │    - File in memory (req.file.buffer)      │ │
│  └─────────────────────────────────────────────┘ │
│  ┌─────────────────────────────────────────────┐ │
│  │ 7. Filename validation                      │ │
│  │    - No traversal (../)                     │ │
│  │    - No null bytes                          │ │
│  │    - Sanitize name                          │ │
│  └─────────────────────────────────────────────┘ │
│  ┌─────────────────────────────────────────────┐ │
│  │ 8. Magic byte validation                    │ │
│  │    - Verify actual file type                │ │
│  │    - Check against claimed MIME type        │ │
│  └─────────────────────────────────────────────┘ │
│  ┌─────────────────────────────────────────────┐ │
│  │ 9. Content scanning                         │ │
│  │    - Check for executables                  │ │
│  │    - Check for scripts                      │ │
│  │    - PDF security scan                      │ │
│  └─────────────────────────────────────────────┘ │
│  ┌─────────────────────────────────────────────┐ │
│  │ 10. Store document in database              │◄├────┐
│  │     INSERT INTO kyc_documents...            │ │    │
│  │     - file_content: VARBINARY(MAX)          │ │    │
│  │     - file_name, mime_type, size            │ │    │
│  └─────────────────────────────────────────────┘ │    │
│  ┌─────────────────────────────────────────────┐ │    │
│  │ 11. Queue KYC processing job                │──┼────┼──┐
│  │     kycQueue.add('process-document', {...}) │ │    │  │
│  └─────────────────────────────────────────────┘ │    │  │
│  ┌─────────────────────────────────────────────┐ │    │  │
│  │ 12. Return response                         │ │    │  │
│  │     { documentId: 456, status: 'queued' }   │ │    │  │
│  └─────────────────────────────────────────────┘ │    │  │
└───────────────────────────────────────────────────┘    │  │
                                                          │  │
                                      ┌──────────────┐    │  │
                                      │   Database   │◄───┘  │
                                      │ kyc_documents│       │
                                      └──────────────┘       │
                                                             │
┌──────────────────────────────────────────────────────┐    │
│                 KYC Worker                           │◄───┘
│  ┌────────────────────────────────────────────────┐ │
│  │ 13. Process job from queue                     │ │
│  │     - Retrieve document from database          │─┼────┐
│  └────────────────────────────────────────────────┘ │    │
│  ┌────────────────────────────────────────────────┐ │    │
│  │ 14. Upload to S3 (temporary)                   │──┼──┐ │
│  │     s3://nedaccess-textract/doc-456.pdf        │ │  │ │
│  └────────────────────────────────────────────────┘ │  │ │
│  ┌────────────────────────────────────────────────┐ │  │ │
│  │ 15. Call AWS Textract                          │──┼──┼─┼──┐
│  │     AnalyzeDocument({ S3Object: {...} })       │ │  │ │  │
│  └────────────────────────────────────────────────┘ │  │ │  │
│  ┌────────────────────────────────────────────────┐ │  │ │  │
│  │ 16. Parse extracted text                       │ │  │ │  │
│  │     - Extract fields (Name, ID, DOB, etc.)     │ │  │ │  │
│  └────────────────────────────────────────────────┘ │  │ │  │
│  ┌────────────────────────────────────────────────┐ │  │ │  │
│  │ 17. Update document in database                │─┼──┘ │  │
│  │     UPDATE kyc_documents SET                   │ │    │  │
│  │       extracted_text = ...,                    │ │    │  │
│  │       ocr_status = 'completed'                 │ │    │  │
│  └────────────────────────────────────────────────┘ │    │  │
│  ┌────────────────────────────────────────────────┐ │    │  │
│  │ 18. Delete from S3                             │──┼────┘  │
│  └────────────────────────────────────────────────┘ │       │
└──────────────────────────────────────────────────────┘       │
                                                               │
                              ┌────────────────┐               │
                              │   AWS S3       │◄──────────────┘
                              │ (temporary)    │
                              └────────────────┘
                                      │
                                      ▼
                              ┌────────────────┐
                              │ AWS Textract   │
                              │  (OCR Service) │
                              └────────────────┘
```

---

## Deployment Architecture

### Staging Environment

**Server**: `nedaccess.today-ww.net` (102.218.213.61)  
**Access**: WireGuard VPN required  
**User**: `deployer`  
**Domain**: `https://nedaccess.today-ww.net`

```
┌──────────────────────────────────────────────────────┐
│             Ubuntu Server 22.04 LTS                  │
│  ┌────────────────────────────────────────────────┐ │
│  │            WireGuard VPN                       │ │
│  │  • IP: 102.218.213.61                          │ │
│  │  • Port: 51820/udp                             │ │
│  │  • Required for SSH access                     │ │
│  └────────────────────────────────────────────────┘ │
│                                                      │
│  ┌────────────────────────────────────────────────┐ │
│  │              UFW Firewall                      │ │
│  │  • 22/tcp (SSH, VPN only)                      │ │
│  │  • 80/tcp (HTTP → 443 redirect)                │ │
│  │  • 443/tcp (HTTPS)                             │ │
│  │  • 51820/udp (WireGuard)                       │ │
│  └────────────────────────────────────────────────┘ │
│                                                      │
│  ┌────────────────────────────────────────────────┐ │
│  │        Nginx (Reverse Proxy)                   │ │
│  │  • Listen: 80, 443                             │ │
│  │  • SSL/TLS Termination                         │ │
│  │  • Static file serving                         │ │
│  │  • API proxying                                │ │
│  └────────────────────────────────────────────────┘ │
│                                                      │
│  ┌────────────────────────────────────────────────┐ │
│  │         PM2 Process Manager                    │ │
│  │  ┌──────────────────────────────────────────┐ │ │
│  │  │ backend-staging (cluster, 2 instances)   │ │ │
│  │  │  • Port: 4001                            │ │ │
│  │  │  • Memory: 500MB max                     │ │ │
│  │  └──────────────────────────────────────────┘ │ │
│  │  ┌──────────────────────────────────────────┐ │ │
│  │  │ frontend-staging (serve)                 │ │ │
│  │  │  • Port: 3000                            │ │ │
│  │  └──────────────────────────────────────────┘ │ │
│  │  ┌──────────────────────────────────────────┐ │ │
│  │  │ kyc-worker-staging                       │ │ │
│  │  │  • Memory: 300MB max                     │ │ │
│  │  └──────────────────────────────────────────┘ │ │
│  │  ┌──────────────────────────────────────────┐ │ │
│  │  │ textract-worker-staging                  │ │ │
│  │  │  • Memory: 300MB max                     │ │ │
│  │  └──────────────────────────────────────────┘ │ │
│  └────────────────────────────────────────────────┘ │
│                                                      │
│  ┌────────────────────────────────────────────────┐ │
│  │         Application Files                      │ │
│  │  /var/www/backend-staging/current/             │ │
│  │  /var/www/frontend-staging/current/            │ │
│  │  /var/www/frontend-staging-static/             │ │
│  └────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────┘
                        │
                        │ TLS Connection (1433)
                        ▼
            ┌──────────────────────────┐
            │   MS SQL Server          │
            │  • Azure SQL or On-Prem  │
            │  • TDE Encryption        │
            │  • Automated Backups     │
            └──────────────────────────┘
```

### Deployment Process

**PowerShell Scripts**:
- `backend/deploy-staging.ps1`
- `frontend/deploy-staging.ps1`

**Steps**:
1. **Build locally** (Windows dev machine)
2. **Package** (tar.gz with dist/, package.json, .env)
3. **Upload** (SCP to server)
4. **Extract** to timestamped release directory
5. **Install dependencies** (`yarn install`)
6. **Run migrations** (`yarn typeorm migration:run`)
7. **Sync dropdowns** (`yarn sync:dropdowns`)
8. **Update symlink** (`current → releases/20260206120000`)
9. **Restart PM2** (`pm2 restart backend-staging`)
10. **Health check** (`curl http://127.0.0.1:4001/healthz`)

### Production Environment (Separate)

**Server**: `nedaccessprodww1@102.218.213.62`  
**Domain**: `https://nedaccess.today.com.na`

**Differences from Staging**:
- Separate server
- Production database
- Production AWS credentials
- Stricter security settings
- No debug logging

---

## Architecture Principles

### 1. Separation of Concerns
- **Nginx**: Network/HTTP layer
- **Frontend**: User interface
- **Backend**: Business logic
- **Database**: Data persistence
- **Workers**: Async processing

### 2. Security Layers
- **Network**: VPN, firewall, rate limiting
- **Application**: Authentication, authorization, input validation
- **Data**: Encryption at rest and in transit

### 3. Scalability
- **PM2 Cluster Mode**: Utilize multiple CPU cores
- **Connection Pooling**: Reuse database connections
- **Queue System**: Handle async workloads
- **Caching**: Browser caching, query caching

### 4. Reliability
- **PM2 Auto-Restart**: Automatic recovery from crashes
- **Database Backups**: Daily full, hourly transaction logs
- **Health Checks**: `/healthz`, `/readyz` endpoints
- **Error Logging**: Winston structured logging

### 5. Maintainability
- **TypeScript**: Type safety
- **Centralized Queries**: All SQL in `queries/` directory
- **Middleware Pattern**: Reusable request handling
- **Environment Variables**: Configuration without code changes

---

## Performance Metrics

### Response Times
- **Static files**: <50ms
- **API requests**: <200ms (avg)
- **Database queries**: <100ms (avg)
- **File uploads**: <2s (10MB)

### Throughput
- **Nginx**: 60 req/min per IP (rate limit)
- **Backend**: ~300 req/sec (2 instances)
- **Database**: 10 concurrent connections

### Resource Usage
- **Backend**: ~200MB RAM per instance
- **Workers**: ~100MB RAM each
- **Database**: Connection pool of 10

---

## Monitoring & Observability

### Health Checks
- `GET /healthz` → `{"status":"ok"}`
- `GET /readyz` → Database, Redis checks

### Logging
- **Winston**: Structured JSON logs
- **PM2 Logs**: Application logs
- **Nginx Logs**: Access and error logs
- **Audit Log**: Security events in database

### Metrics
- Request latency
- Error rates
- Resource usage (CPU, memory)
- Queue lengths

---

## Conclusion

The NedAccess architecture follows modern best practices with:
- **Clear separation of concerns** (presentation, business logic, data)
- **Security at every layer** (network, application, data)
- **Scalable design** (clustering, queues, caching)
- **Observable system** (logging, monitoring, health checks)
- **Maintainable codebase** (TypeScript, centralized patterns)

This architecture supports the platform's goals of secure customer onboarding, KYC compliance, and efficient application processing while maintaining high availability and performance.

---

**Document Version**: 1.0  
**Last Updated**: February 6, 2026  
**Maintained By**: NedAccess Development Team
