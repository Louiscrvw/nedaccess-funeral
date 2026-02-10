# Authorization & Access Control

## Overview

NedAccess implements a comprehensive authorization system combining Role-Based Access Control (RBAC), resource ownership validation, product-level access control, and workflow state-based permissions. This multi-layered approach ensures users can only access resources and perform actions appropriate to their role and ownership.

## Table of Contents

1. [Role-Based Access Control (RBAC)](#role-based-access-control-rbac)
2. [Core Authorization Middleware](#core-authorization-middleware)
3. [Resource Ownership Validation](#resource-ownership-validation)
4. [Product-Level Access Control](#product-level-access-control)
5. [Agent-Specific Authorization](#agent-specific-authorization)
6. [Workflow State-Based Authorization](#workflow-state-based-authorization)
7. [API Key Authorization](#api-key-authorization)
8. [Frontend Authorization](#frontend-authorization)
9. [Security Event Logging](#security-event-logging)

---

## Role-Based Access Control (RBAC)

### Role Hierarchy

**Location**: Throughout application, defined in user entities

```
admin (Highest privilege)
  ↓
ops (Operations and back office staff)
  ↓
agent (Financial advisors)
  ↓
user (Standard customers)
```

### Role Definitions

#### Admin Role

**Privileges**:
- Full system access
- Bypasses all restrictions
- User management
- System configuration
- API key management
- Form management
- Product management
- AWS configuration
- All reports and analytics

**Use Cases**:
- System administrators
- Technical support (elevated access)
- Emergency access

**Security**:
- Admin registration requires `ADMIN_REGISTRATION_TOKEN`
- Admin allowlist via `AUTH_ADMIN_USER_IDS` environment variable
- All admin actions logged

#### OPS Role

**Privileges**:
- Product-scoped application access (via `user_product_access`)
- Application review and processing
- Document viewing
- Status updates within workflow
- KYC review
- OCR document review

**Restrictions**:
- Cannot access applications outside assigned products
- Cannot manage users
- Cannot change system configuration
- Cannot manage API keys

**Use Cases**:
- Loan officers
- Underwriters
- Application processors
- Product-specific teams

#### Agent Role

**Privileges**:
- Client management
- Create applications for clients
- View/edit applications created by agent
- View applications for linked clients
- Agent portal access
- Commission tracking

**Restrictions**:
- Cannot access other agents' clients
- Cannot access non-linked applications
- Limited reporting access
- Cannot manage system configuration

**Use Cases**:
- Financial advisors
- Sales agents
- Brokers
- Third-party intermediaries

#### User Role

**Privileges**:
- Create own applications
- View own applications
- Submit documents
- Complete KYC
- Track application status

**Restrictions**:
- Can only access own resources
- Cannot view other users' data
- Limited to customer-facing features

**Use Cases**:
- Customers
- Applicants
- End users

---

## Core Authorization Middleware

### Location

`backend/src/middleware/auth.ts`

### requireAuth

**Purpose**: Validate authentication and attach user to request

```typescript
async function requireAuth(
  req: Request, 
  res: Response, 
  next: NextFunction
): Promise<void> {
  try {
    // 1. Extract token from cookie or header
    let token = req.cookies.accessToken;
    
    if (!token) {
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        token = authHeader.substring(7);
      }
    }
    
    if (!token) {
      // Dev headers fallback (non-production only)
      if (process.env.NODE_ENV !== 'production') {
        const devUserId = req.headers['x-user-id'];
        const devRoles = req.headers['x-user-roles'];
        
        if (devUserId && devRoles) {
          req.user = {
            id: parseInt(devUserId as string),
            roles: (devRoles as string).split(',')
          };
          return next();
        }
      }
      
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // 2. Verify token signature and expiration
    const decoded = verifyAccessToken(token);
    
    // 3. Check token revocation
    if (await isTokenRevoked(token)) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'token_revoked' });
    }
    
    // 4. Check session age (absolute timeout)
    const sessionAge = Date.now() - (decoded.sessionCreatedAt * 1000);
    const maxAge = 5 * 24 * 60 * 60 * 1000; // 5 days
    
    if (sessionAge > maxAge) {
      clearAuthCookies(res);
      return res.status(401).json({ error: 'session_expired' });
    }
    
    // 5. Check admin allowlist
    const adminUserIds = process.env.AUTH_ADMIN_USER_IDS?.split(',').map(Number) || [];
    const isInAllowlist = adminUserIds.includes(decoded.sub);
    
    // 6. Attach user to request
    req.user = {
      id: decoded.sub,
      roles: isInAllowlist ? [...decoded.roles, 'admin'] : decoded.roles
    };
    
    // 7. Set token expiration hint
    const expiresIn = decoded.exp - Math.floor(Date.now() / 1000);
    if (expiresIn < 10 * 60) { // Less than 10 minutes
      res.setHeader('X-Token-Expiring-Soon', 'true');
      res.setHeader('X-Token-Expires-In', expiresIn.toString());
    }
    
    next();
  } catch (error) {
    logSecurityEvent('UNAUTHORIZED_ACCESS', {
      path: req.path,
      method: req.method,
      ip: req.ip,
      error: error.message
    });
    
    return res.status(401).json({ error: 'unauthorized' });
  }
}
```

**Usage**:
```typescript
// Protect route - requires valid JWT
router.get('/profile', requireAuth, getProfile);
```

### requireRole

**Purpose**: Require user to have at least one of specified roles

```typescript
function requireRole(...allowedRoles: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'unauthorized' });
      }
      
      // Check admin allowlist
      const adminUserIds = process.env.AUTH_ADMIN_USER_IDS?.split(',').map(Number) || [];
      if (adminUserIds.includes(req.user.id)) {
        return next(); // Admin allowlist bypasses role check
      }
      
      // Check if user has any of the allowed roles
      const hasRole = req.user.roles.some(role => allowedRoles.includes(role));
      
      if (!hasRole) {
        logSecurityEvent('FORBIDDEN_ACCESS', {
          userId: req.user.id,
          requiredRoles: allowedRoles,
          userRoles: req.user.roles,
          path: req.path,
          method: req.method,
          ip: req.ip
        });
        
        return res.status(403).json({ 
          error: 'forbidden',
          message: 'Insufficient permissions'
        });
      }
      
      next();
    } catch (error) {
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}
```

**Usage**:
```typescript
// Require admin OR ops role
router.get('/applications', requireAuth, requireRole('admin', 'ops'), listApplications);

// Require only admin
router.delete('/users/:id', requireAuth, requireRole('admin'), deleteUser);
```

### requireOwnerOrRole

**Purpose**: Allow access if user owns resource OR has specified role

```typescript
function requireOwnerOrRole(role?: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const applicationId = parseInt(req.params.id);
      
      // Fetch application
      const application = await AppDataSource.query(
        'SELECT * FROM applications WHERE id = @0',
        [applicationId]
      );
      
      if (!application[0]) {
        return res.status(404).json({ error: 'not_found' });
      }
      
      const app = application[0];
      
      // Check if admin
      if (req.user!.roles.includes('admin')) {
        return next();
      }
      
      // Check if ops role (if specified)
      if (role && req.user!.roles.includes(role)) {
        return next();
      }
      
      // Check if user owns application
      if (app.user_id === req.user!.id) {
        return next();
      }
      
      // Check if agent created application
      if (app.created_by_agent_id === req.user!.id) {
        return next();
      }
      
      // Unauthorized
      logSecurityEvent('UNAUTHORIZED_ACCESS', {
        userId: req.user!.id,
        resourceType: 'application',
        resourceId: applicationId,
        reason: 'Not owner and insufficient role'
      });
      
      return res.status(403).json({ error: 'forbidden' });
    } catch (error) {
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}
```

**Usage**:
```typescript
// Owner OR ops can view
router.get('/applications/:id', requireAuth, requireOwnerOrRole('ops'), getApplication);
```

### requireKycSessionOwner

**Purpose**: Validate KYC session ownership

```typescript
function requireKycSessionOwner(role?: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = parseInt(req.params.sessionId || req.params.id);
      
      const session = await AppDataSource.query(
        'SELECT * FROM kyc_sessions WHERE id = @0',
        [sessionId]
      );
      
      if (!session[0]) {
        return res.status(404).json({ error: 'session_not_found' });
      }
      
      // Admin bypass
      if (req.user!.roles.includes('admin')) {
        return next();
      }
      
      // Role bypass (ops)
      if (role && req.user!.roles.includes(role)) {
        return next();
      }
      
      // Owner check
      if (session[0].user_id === req.user!.id) {
        return next();
      }
      
      return res.status(403).json({ error: 'forbidden' });
    } catch (error) {
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}
```

### blockAgents

**Purpose**: Block agent role from user-only routes

```typescript
function blockAgents(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.roles.includes('agent') && !req.user?.roles.includes('ops')) {
    return res.status(403).json({ 
      error: 'forbidden',
      message: 'Agents cannot access this resource'
    });
  }
  next();
}
```

**Usage**:
```typescript
// User-only route - agents cannot access
router.post('/applications/create', requireAuth, blockAgents, createApplication);
```

---

## Resource Ownership Validation

### Application Ownership

**Location**: `backend/src/middleware/applicationOwnership.ts`

#### verifyApplicationOwnership

```typescript
async function verifyApplicationOwnership(
  req: Request, 
  res: Response, 
  next: NextFunction
): Promise<void> {
  try {
    const applicationId = parseInt(req.params.id || req.params.applicationId);
    
    const applications = await AppDataSource.query(
      `SELECT a.*, u.roles 
       FROM applications a
       LEFT JOIN users u ON u.id = a.created_by_agent_id
       WHERE a.id = @0`,
      [applicationId]
    );
    
    if (!applications[0]) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const application = applications[0];
    
    // Admin and ops can access any application
    if (req.user!.roles.includes('admin') || req.user!.roles.includes('ops')) {
      req.application = application;
      return next();
    }
    
    // User owns application
    if (application.user_id === req.user!.id) {
      req.application = application;
      return next();
    }
    
    // Agent created application
    if (application.created_by_agent_id === req.user!.id) {
      req.application = application;
      return next();
    }
    
    // Check if agent is linked to user via agent_clients
    if (req.user!.roles.includes('agent')) {
      const clientLinks = await AppDataSource.query(
        `SELECT 1 FROM agent_clients 
         WHERE agent_id = @0 AND client_id = @1 AND is_active = 1`,
        [req.user!.id, application.user_id]
      );
      
      if (clientLinks[0]) {
        req.application = application;
        return next();
      }
    }
    
    // Unauthorized
    logSecurityEvent('UNAUTHORIZED_ACCESS', {
      userId: req.user!.id,
      applicationId,
      reason: 'Not owner, creator, or linked agent'
    });
    
    return res.status(403).json({ error: 'forbidden' });
  } catch (error) {
    return res.status(500).json({ error: 'internal_error' });
  }
}
```

#### verifyApplicationStatus

```typescript
function verifyApplicationStatus(allowedStatuses: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.application) {
      return res.status(500).json({ error: 'Application not loaded' });
    }
    
    if (!allowedStatuses.includes(req.application.status)) {
      return res.status(400).json({ 
        error: 'invalid_status',
        message: `Application must be in one of: ${allowedStatuses.join(', ')}`,
        currentStatus: req.application.status
      });
    }
    
    next();
  };
}
```

**Usage**:
```typescript
// Verify ownership then check status
router.patch('/applications/:id/submit', 
  requireAuth,
  verifyApplicationOwnership,
  verifyApplicationStatus(['draft', 'incomplete']),
  submitApplication
);
```

---

## Product-Level Access Control

### Location

`backend/src/middleware/productAccess.ts`

### Purpose

OPS users are restricted to specific products they're authorized to handle. This provides granular access control for large operations teams.

### Database Schema

```sql
CREATE TABLE user_product_access (
  id INT IDENTITY(1,1) PRIMARY KEY,
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  granted_by INT NOT NULL,
  granted_at DATETIME2 DEFAULT GETDATE(),
  revoked_at DATETIME2 NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (granted_by) REFERENCES users(id)
);

CREATE UNIQUE INDEX idx_user_product_active 
  ON user_product_access(user_id, product_id) 
  WHERE revoked_at IS NULL;
```

### requireProductAccess

**Purpose**: Enforce product-level access for OPS users

```typescript
async function requireProductAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Admin bypass
    if (req.user!.roles.includes('admin')) {
      return next();
    }
    
    // Only apply to OPS users
    if (!req.user!.roles.includes('ops')) {
      return next();
    }
    
    const productId = parseInt(req.params.productId || req.body.productId);
    
    if (!productId) {
      return res.status(400).json({ error: 'product_id_required' });
    }
    
    // Check access
    const hasAccess = await AppDataSource.query(
      `SELECT 1 FROM user_product_access 
       WHERE user_id = @0 AND product_id = @1 AND revoked_at IS NULL`,
      [req.user!.id, productId]
    );
    
    if (!hasAccess[0]) {
      logSecurityEvent('FORBIDDEN_ACCESS', {
        userId: req.user!.id,
        productId,
        reason: 'OPS user lacks product access'
      });
      
      return res.status(403).json({ 
        error: 'forbidden',
        message: 'You do not have access to this product'
      });
    }
    
    next();
  } catch (error) {
    return res.status(500).json({ error: 'internal_error' });
  }
}
```

### requireApplicationAccess

**Purpose**: Check product access for application-based operations

```typescript
async function requireApplicationAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Admin bypass
    if (req.user!.roles.includes('admin')) {
      return next();
    }
    
    // Only apply to OPS users
    if (!req.user!.roles.includes('ops')) {
      return next();
    }
    
    const applicationId = parseInt(req.params.id || req.params.applicationId);
    
    // Fetch application's product_id
    const applications = await AppDataSource.query(
      'SELECT product_id FROM applications WHERE id = @0',
      [applicationId]
    );
    
    if (!applications[0]) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const productId = applications[0].product_id;
    
    // Check access
    const hasAccess = await AppDataSource.query(
      `SELECT 1 FROM user_product_access 
       WHERE user_id = @0 AND product_id = @1 AND revoked_at IS NULL`,
      [req.user!.id, productId]
    );
    
    if (!hasAccess[0]) {
      return res.status(403).json({ 
        error: 'forbidden',
        message: 'You do not have access to applications for this product'
      });
    }
    
    next();
  } catch (error) {
    return res.status(500).json({ error: 'internal_error' });
  }
}
```

### Product Access Management

**Location**: `backend/src/queries/userProductAccess.ts`

```typescript
// Grant access to product
async function grantProductAccess(
  userId: number,
  productId: number,
  grantedBy: number
): Promise<void> {
  await AppDataSource.query(
    `INSERT INTO user_product_access (user_id, product_id, granted_by)
     VALUES (@0, @1, @2)`,
    [userId, productId, grantedBy]
  );
  
  logSecurityEvent('PRODUCT_ACCESS_GRANTED', {
    userId,
    productId,
    grantedBy
  });
}

// Revoke access to product
async function revokeProductAccess(
  userId: number,
  productId: number
): Promise<void> {
  await AppDataSource.query(
    `UPDATE user_product_access 
     SET revoked_at = GETDATE() 
     WHERE user_id = @0 AND product_id = @1 AND revoked_at IS NULL`,
    [userId, productId]
  );
  
  logSecurityEvent('PRODUCT_ACCESS_REVOKED', {
    userId,
    productId
  });
}

// Get authorized product IDs for user
async function getAuthorizedProductIds(userId: number): Promise<number[]> {
  const results = await AppDataSource.query(
    `SELECT product_id FROM user_product_access 
     WHERE user_id = @0 AND revoked_at IS NULL`,
    [userId]
  );
  
  return results.map(r => r.product_id);
}
```

---

## Agent-Specific Authorization

### Location

`backend/src/middleware/agent.ts`

### requireAgentOrOwner

**Purpose**: Allow access to agents for their created applications or linked clients

```typescript
async function requireAgentOrOwner(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const applicationId = parseInt(req.params.id);
    
    // Admin/ops bypass
    if (req.user!.roles.includes('admin') || req.user!.roles.includes('ops')) {
      return next();
    }
    
    const applications = await AppDataSource.query(
      'SELECT * FROM applications WHERE id = @0',
      [applicationId]
    );
    
    if (!applications[0]) {
      return res.status(404).json({ error: 'not_found' });
    }
    
    const app = applications[0];
    
    // User owns application
    if (app.user_id === req.user!.id) {
      return next();
    }
    
    // Agent created application
    if (req.user!.roles.includes('agent') && app.created_by_agent_id === req.user!.id) {
      return next();
    }
    
    // Agent linked to client
    if (req.user!.roles.includes('agent')) {
      const links = await AppDataSource.query(
        `SELECT 1 FROM agent_clients 
         WHERE agent_id = @0 AND client_id = @1 AND is_active = 1`,
        [req.user!.id, app.user_id]
      );
      
      if (links[0]) {
        return next();
      }
    }
    
    return res.status(403).json({ error: 'forbidden' });
  } catch (error) {
    return res.status(500).json({ error: 'internal_error' });
  }
}
```

### requireKycOrAgentOverride

**Purpose**: Allow agents/admin/ops to bypass KYC requirements

```typescript
function requireKycOrAgentOverride(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // Agents, admin, ops bypass KYC check
  const bypassRoles = ['agent', 'admin', 'ops'];
  const hasBypassRole = req.user!.roles.some(role => bypassRoles.includes(role));
  
  if (hasBypassRole) {
    return next();
  }
  
  // Check KYC status for users
  // (Implementation continues with KYC check)
  next();
}
```

---

## Workflow State-Based Authorization

### Location

`backend/src/services/workflow.ts`

### Concept

Each workflow state defines which roles can edit applications in that state:

```json
{
  "id": "submitted",
  "editableBy": ["ops", "admin"],
  "transitions": [...]
}
```

### Implementation

```typescript
async function transitionWorkflow(params: {
  applicationId: number;
  toState: string;
  actorId: number;
  actorRoles: string[];
  reason?: string;
}): Promise<void> {
  const { applicationId, toState, actorId, actorRoles, reason } = params;
  
  // Fetch application
  const app = await getApplicationById(applicationId);
  
  // Fetch workflow definition
  const workflow = await getWorkflowForProduct(app.product_id);
  
  // Find current state
  const currentState = workflow.states.find(s => s.id === app.status);
  
  // Find target state
  const targetState = workflow.states.find(s => s.id === toState);
  
  // Check if actor has permission to edit current state
  const editableBy = currentState.editableBy || [];
  const roleAllowed = editableBy.length === 0 || 
    actorRoles.some(role => editableBy.includes(role));
  
  if (!roleAllowed) {
    logSecurityEvent('FORBIDDEN_ACCESS', {
      userId: actorId,
      applicationId,
      currentState: currentState.id,
      attemptedTransition: toState,
      userRoles: actorRoles,
      requiredRoles: editableBy
    });
    
    throw new Error('forbidden');
  }
  
  // Check transition conditions
  const transition = currentState.transitions.find(t => t.to === toState);
  
  if (!transition) {
    throw new Error('Invalid transition');
  }
  
  // Evaluate conditions (if any)
  if (transition.when && !evaluateConditions(transition.when, app)) {
    throw new Error('Transition conditions not met');
  }
  
  // Perform transition
  await updateApplicationStatus(applicationId, toState, actorId, reason);
  
  // Log state change
  await logWorkflowTransition({
    applicationId,
    fromState: currentState.id,
    toState: targetState.id,
    actorId,
    reason
  });
}
```

### Editing Restrictions

```typescript
async function canEditApplication(
  applicationId: number,
  userId: number,
  userRoles: string[]
): Promise<boolean> {
  const app = await getApplicationById(applicationId);
  const workflow = await getWorkflowForProduct(app.product_id);
  const currentState = workflow.states.find(s => s.id === app.status);
  
  const editableBy = currentState.editableBy || [];
  
  // Empty array = anyone can edit
  if (editableBy.length === 0) {
    return true;
  }
  
  // Check if user has required role
  return userRoles.some(role => editableBy.includes(role));
}
```

**Usage in Routes**:
```typescript
router.patch('/applications/:id', requireAuth, async (req, res) => {
  const canEdit = await canEditApplication(
    req.params.id,
    req.user!.id,
    req.user!.roles
  );
  
  if (!canEdit) {
    return res.status(403).json({ 
      error: 'forbidden',
      message: 'Application is in a state that cannot be edited by your role'
    });
  }
  
  // Continue with update...
});
```

---

## API Key Authorization

### Location

`backend/src/middleware/apiKey.ts`

### Purpose

Allow third-party integrations to authenticate using API keys with scoped permissions.

### Database Schema

```sql
CREATE TABLE api_keys (
  id INT IDENTITY(1,1) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  key_hash VARCHAR(255) NOT NULL UNIQUE,
  key_prefix VARCHAR(20) NOT NULL,
  scopes TEXT NOT NULL,
  created_by INT NOT NULL,
  created_at DATETIME2 DEFAULT GETDATE(),
  last_used_at DATETIME2 NULL,
  expires_at DATETIME2 NULL,
  revoked_at DATETIME2 NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);
```

### requireApiKey

```typescript
function requireApiKey(requiredScopes: string[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Extract API key from header
      let apiKey = req.headers['x-api-key'] as string;
      
      if (!apiKey) {
        const authHeader = req.headers.authorization;
        if (authHeader?.startsWith('ApiKey ')) {
          apiKey = authHeader.substring(7);
        }
      }
      
      if (!apiKey) {
        return res.status(401).json({ error: 'api_key_required' });
      }
      
      // Check environment-based keys (legacy)
      const envKeys = parseEnvApiKeys(process.env.INTEGRATION_TOKENS);
      const envKey = envKeys.find(k => timingSafeCompare(k.key, apiKey));
      
      if (envKey) {
        // Validate scopes
        const hasRequiredScopes = requiredScopes.every(s => 
          envKey.scopes.includes(s)
        );
        
        if (!hasRequiredScopes) {
          return res.status(403).json({ 
            error: 'insufficient_scope',
            required: requiredScopes,
            provided: envKey.scopes
          });
        }
        
        req.apiKey = envKey;
        return next();
      }
      
      // Check database keys
      const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
      
      const keys = await AppDataSource.query(
        `SELECT * FROM api_keys 
         WHERE key_hash = @0 
           AND revoked_at IS NULL 
           AND (expires_at IS NULL OR expires_at > GETDATE())`,
        [keyHash]
      );
      
      if (!keys[0]) {
        return res.status(401).json({ error: 'invalid_api_key' });
      }
      
      const key = keys[0];
      const scopes = JSON.parse(key.scopes);
      
      // Validate scopes
      const hasRequiredScopes = requiredScopes.every(s => scopes.includes(s));
      
      if (!hasRequiredScopes) {
        return res.status(403).json({ 
          error: 'insufficient_scope',
          required: requiredScopes,
          provided: scopes
        });
      }
      
      // Update last_used_at
      await AppDataSource.query(
        'UPDATE api_keys SET last_used_at = GETDATE() WHERE id = @0',
        [key.id]
      );
      
      req.apiKey = {
        id: key.id,
        name: key.name,
        scopes
      };
      
      next();
    } catch (error) {
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}
```

**Usage**:
```typescript
// Require API key with specific scopes
router.get('/api/applications', 
  requireApiKey(['applications:read']),
  listApplications
);

router.post('/api/applications',
  requireApiKey(['applications:write']),
  createApplication
);
```

### Available Scopes

```typescript
const API_SCOPES = [
  'applications:read',
  'applications:write',
  'documents:read',
  'documents:write',
  'kyc:read',
  'kyc:write',
  'users:read',
  'users:write',
  'products:read',
  'webhooks:manage'
];
```

### Timing-Safe Comparison

```typescript
function timingSafeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  
  return crypto.timingSafeEqual(bufA, bufB);
}
```

**Why?** Prevents timing attacks where attacker measures response time to guess API key characters.

---

## Frontend Authorization

### Location

`frontend/src/app/auth.tsx`, `frontend/src/lib/permissions.ts`

### Route Guards

#### RequireAuth

```typescript
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { data: session, isLoading } = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      const res = await api.get('/auth/session');
      return res.data;
    }
  });
  
  if (isLoading) {
    return <LoadingSpinner />;
  }
  
  if (!session) {
    return <Navigate to="/login" />;
  }
  
  if (session.requiresPasswordReset) {
    return <Navigate to="/reset-password" />;
  }
  
  return <>{children}</>;
}
```

#### RequireAdmin

```typescript
function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { data: session } = useQuery(['session']);
  
  if (!session?.user) {
    return <Navigate to="/login" />;
  }
  
  if (!isAdmin(session.user)) {
    return <Navigate to="/" />;
  }
  
  return <>{children}</>;
}
```

#### RequireAgent

```typescript
function RequireAgent({ children }: { children: React.ReactNode }) {
  const { data: session } = useQuery(['session']);
  const { initializeCsrf } = useCsrf();
  
  useEffect(() => {
    initializeCsrf(); // Load CSRF token for agent actions
  }, []);
  
  if (!canAccessAgentPortal(session?.user)) {
    return <Navigate to="/" />;
  }
  
  return <>{children}</>;
}
```

### Permission Helpers

**Location**: `frontend/src/lib/permissions.ts`

```typescript
export function hasRole(user: User, role: string): boolean {
  return user.roles.includes(role);
}

export function isAdmin(user: User): boolean {
  return hasRole(user, 'admin');
}

export function isOps(user: User): boolean {
  return hasRole(user, 'ops');
}

export function isAgent(user: User): boolean {
  return hasRole(user, 'agent') || hasRole(user, 'ops');
}

export function canAccessAgentPortal(user?: User): boolean {
  if (!user) return false;
  return hasRole(user, 'agent') || hasRole(user, 'ops') || hasRole(user, 'admin');
}

export function canAccessAdminPanel(user?: User): boolean {
  if (!user) return false;
  return hasRole(user, 'admin') || hasRole(user, 'ops');
}

export function canManageAWS(user?: User): boolean {
  return isAdmin(user);
}

export function canManageAPIKeys(user?: User): boolean {
  return isAdmin(user);
}

export function canManageForms(user?: User): boolean {
  return isAdmin(user);
}

export function canViewApplications(user?: User): boolean {
  if (!user) return false;
  return isAdmin(user) || isOps(user);
}

export function canManageUsers(user?: User): boolean {
  return isAdmin(user);
}

export function canViewReports(user?: User): boolean {
  return isAdmin(user);
}

export function canViewOcr(user?: User): boolean {
  if (!user) return false;
  return isAdmin(user) || isOps(user) || isAgent(user);
}
```

**Usage in Components**:
```typescript
function AdminPanel() {
  const { data: session } = useQuery(['session']);
  
  return (
    <div>
      {canManageUsers(session?.user) && <UserManagement />}
      {canManageAPIKeys(session?.user) && <APIKeyManagement />}
      {canManageForms(session?.user) && <FormBuilder />}
    </div>
  );
}
```

---

## Security Event Logging

### Location

`backend/src/services/securityLogger.ts`

### Event Types

```typescript
type SecurityEventType =
  | 'LOGIN_FAILED'
  | 'LOGIN_SUCCESS'
  | 'LOGOUT'
  | 'UNAUTHORIZED_ACCESS'
  | 'FORBIDDEN_ACCESS'
  | 'PRIVILEGE_ESCALATION'
  | 'ACCOUNT_LOCKED'
  | 'PASSWORD_CHANGED'
  | 'TOKEN_REVOKED'
  | 'TOKEN_EXPIRED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'PRODUCT_ACCESS_GRANTED'
  | 'PRODUCT_ACCESS_REVOKED'
  | 'API_KEY_CREATED'
  | 'API_KEY_REVOKED';
```

### Implementation

```typescript
async function logSecurityEvent(
  eventType: SecurityEventType,
  context: Record<string, any>
): Promise<void> {
  try {
    // Log to structured logger
    logger.security({
      event: eventType,
      timestamp: new Date().toISOString(),
      ...context
    });
    
    // Persist to database
    await AppDataSource.query(
      `INSERT INTO audit_log (
        event_type,
        user_id,
        ip_address,
        path,
        method,
        metadata,
        created_at
      ) VALUES (@0, @1, @2, @3, @4, @5, GETDATE())`,
      [
        eventType,
        context.userId || null,
        context.ip || null,
        context.path || null,
        context.method || null,
        JSON.stringify(context)
      ]
    );
  } catch (error) {
    // Never let logging failures break the application
    logger.error('Failed to log security event', { error, eventType, context });
  }
}
```

### Usage in Authorization

```typescript
// Log forbidden access
if (!hasPermission) {
  await logSecurityEvent('FORBIDDEN_ACCESS', {
    userId: req.user!.id,
    path: req.path,
    method: req.method,
    ip: req.ip,
    requiredRoles: ['admin'],
    userRoles: req.user!.roles,
    reason: 'Insufficient permissions'
  });
  
  return res.status(403).json({ error: 'forbidden' });
}

// Log privilege escalation attempt
if (isPrivilegeEscalation(requestedRole, currentRoles)) {
  await logSecurityEvent('PRIVILEGE_ESCALATION', {
    userId: req.user!.id,
    requestedRole,
    currentRoles,
    ip: req.ip
  });
  
  return res.status(403).json({ error: 'privilege_escalation_denied' });
}
```

---

## Authorization Best Practices

### Checklist

- [x] Role-based access control implemented
- [x] Resource ownership validated
- [x] Product-level access control for OPS
- [x] Workflow state-based permissions
- [x] API key scopes enforced
- [x] Frontend route guards
- [x] Admin allowlist for emergency access
- [x] Security event logging for all authorization failures
- [x] Timing-safe comparisons for secrets
- [x] Defense in depth (multiple authorization layers)

### Common Patterns

**Pattern 1: Admin Bypass**
```typescript
if (req.user!.roles.includes('admin')) {
  return next();
}
// ... continue with regular checks
```

**Pattern 2: Owner OR Role**
```typescript
if (resource.user_id === req.user!.id || req.user!.roles.includes('ops')) {
  return next();
}
```

**Pattern 3: Scope Validation**
```typescript
const hasRequiredScopes = requiredScopes.every(s => apiKey.scopes.includes(s));
```

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
