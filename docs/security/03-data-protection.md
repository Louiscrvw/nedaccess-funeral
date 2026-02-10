# Data Protection & Encryption

## Overview

NedAccess implements comprehensive data protection using industry-standard encryption algorithms for data at rest and in transit. This document covers all encryption mechanisms, key management, and secure storage practices.

## Table of Contents

1. [Encryption at Rest](#encryption-at-rest)
2. [Encryption in Transit](#encryption-in-transit)
3. [Key Management](#key-management)
4. [Database Encryption](#database-encryption)
5. [Document Storage](#document-storage)
6. [Credential Encryption](#credential-encryption)
7. [Certificate Signatures](#certificate-signatures)
8. [PII Data Protection](#pii-data-protection)

---

## Encryption at Rest

### Password Storage

**Location**: `backend/src/routes/auth.ts`, `backend/src/routes/profile.ts`

#### bcrypt Algorithm

```typescript
import bcrypt from 'bcryptjs';

// Hashing (registration, password change, reset)
const passwordHash = await bcrypt.hash(password, 12);

// Storage
await AppDataSource.query(
  'UPDATE users SET password_hash = @0 WHERE id = @1',
  [passwordHash, userId]
);

// Verification (login)
const isValid = await bcrypt.compare(submittedPassword, storedHash);
```

**Why bcrypt?**
- Purpose-built for password hashing (not general encryption)
- Computationally expensive (resists brute force)
- Automatic salt generation per password
- Adaptive cost factor (can increase as hardware improves)
- Cannot be reversed (one-way hash)

**Cost Factor 12**:
- 2^12 = 4,096 iterations
- Takes ~100-200ms per hash
- Balance between security and user experience
- Recommended by OWASP (min 10, prefer 12+)

**Storage**:
```sql
CREATE TABLE users (
  password_hash NVARCHAR(255) NULL,  -- NULL for SSO users
  ...
);
```

---

### API Key Hashing

**Location**: `backend/src/routes/admin.apiKeys.ts`

#### SHA256 One-Way Hash

```typescript
import crypto from 'crypto';

// Generation
const key = `sk_${crypto.randomBytes(32).toString('hex')}`;
const keyHash = crypto.createHash('sha256').update(key).digest('hex');

// Storage
await AppDataSource.query(
  `INSERT INTO api_keys (key_hash, key_prefix, ...)
   VALUES (@0, @1, ...)`,
  [keyHash, key.substring(0, 10), ...]
);

// Return key to user ONCE
return { key }; // Never stored or shown again
```

**Verification** (timing-safe):
```typescript
function verifyApiKey(submittedKey: string): boolean {
  const submittedHash = crypto.createHash('sha256')
    .update(submittedKey)
    .digest('hex');
  
  const storedHash = getStoredHash();
  
  // Timing-safe comparison
  const bufA = Buffer.from(submittedHash);
  const bufB = Buffer.from(storedHash);
  
  return crypto.timingSafeEqual(bufA, bufB);
}
```

---

### Secrets Encryption

**Location**: `backend/src/services/secrets.ts`

#### AES-256-GCM

```typescript
import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

function sealSecret(plaintext: string): string {
  // Derive 32-byte key from environment variable
  const key = crypto.createHash('sha256')
    .update(process.env.SECRETS_ENC_KEY!)
    .digest()
    .subarray(0, 32);
  
  // Generate random IV (12 bytes for GCM)
  const iv = crypto.randomBytes(12);
  
  // Create cipher
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  
  // Encrypt
  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  // Get authentication tag
  const authTag = cipher.getAuthTag();
  
  // Combine: iv + authTag + encrypted
  const combined = Buffer.concat([
    iv,
    authTag,
    Buffer.from(encrypted, 'hex')
  ]);
  
  return combined.toString('base64');
}

function openSecret(token: string): string {
  const combined = Buffer.from(token, 'base64');
  
  // Extract components
  const iv = combined.subarray(0, 12);
  const authTag = combined.subarray(12, 28);
  const encrypted = combined.subarray(28);
  
  // Derive key
  const key = crypto.createHash('sha256')
    .update(process.env.SECRETS_ENC_KEY!)
    .digest()
    .subarray(0, 32);
  
  // Create decipher
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  
  // Decrypt
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
}
```

**Why AES-256-GCM?**
- Strong symmetric encryption (256-bit key)
- GCM mode provides authentication (detects tampering)
- Fast encryption/decryption
- Industry standard (NIST approved)
- Used by TLS 1.3

**Used For**:
- AWS credentials (`aws_credentials.secret_access_key`)
- Email API keys (`email_credentials.api_key`)
- Any sensitive configuration values

---

### SFTP Credentials Encryption

**Location**: `backend/src/services/sftpService.ts`

#### AES-256-CBC

```typescript
const ALGORITHM = 'aes-256-cbc';

function encryptPassword(password: string): string {
  const key = crypto.createHash('sha256')
    .update(process.env.SFTP_ENCRYPTION_KEY!)
    .digest()
    .subarray(0, 32);
  
  const iv = crypto.randomBytes(16); // 16 bytes for CBC
  
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  
  let encrypted = cipher.update(password, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  // Combine: iv + encrypted
  return iv.toString('hex') + ':' + encrypted;
}

function decryptPassword(encrypted: string): string {
  const [ivHex, encryptedHex] = encrypted.split(':');
  
  const key = crypto.createHash('sha256')
    .update(process.env.SFTP_ENCRYPTION_KEY!)
    .digest()
    .subarray(0, 32);
  
  const iv = Buffer.from(ivHex, 'hex');
  
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  
  let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
}
```

**Why CBC Mode?**
- Well-established mode for SFTP credentials
- IV randomization prevents pattern analysis
- Widely supported

**Used For**:
- SFTP passwords
- SFTP private keys

---

### File Path Encryption (Legacy)

**Location**: `backend/src/services/paths.ts`

#### AES-256-GCM

```typescript
function encryptPath(filePath: string): string {
  const key = crypto.createHash('sha256')
    .update(process.env.FILE_PATH_ENC_KEY!)
    .digest()
    .subarray(0, 32);
  
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  
  let encrypted = cipher.update(filePath, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  const authTag = cipher.getAuthTag();
  
  const combined = Buffer.concat([
    iv,
    authTag,
    Buffer.from(encrypted, 'hex')
  ]);
  
  return combined.toString('base64url'); // URL-safe encoding
}

function decryptPath(token: string): string {
  // Reverse of encrypt...
}
```

**Path Traversal Protection**:
```typescript
function secureJoin(root: string, tokenOrPath: string): string {
  // Decrypt if encrypted
  const filePath = isEncrypted(tokenOrPath) 
    ? decryptPath(tokenOrPath) 
    : tokenOrPath;
  
  // Resolve to absolute path
  const absolute = path.resolve(root, filePath);
  
  // Verify within root
  if (!absolute.startsWith(path.resolve(root))) {
    throw new Error('Path traversal detected');
  }
  
  return absolute;
}
```

---

## Encryption in Transit

### TLS/SSL Configuration

**Location**: `nedaccess-nginx.conf`

#### Nginx SSL Configuration

```nginx
# SSL/TLS Configuration
ssl_protocols TLSv1.2 TLSv1.3;
ssl_prefer_server_ciphers on;

# Modern cipher suite (forward secrecy)
ssl_ciphers 'ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:DHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384';

# SSL session cache
ssl_session_cache shared:SSL:10m;
ssl_session_timeout 10m;

# OCSP stapling
ssl_stapling on;
ssl_stapling_verify on;

# Certificate paths
ssl_certificate /etc/ssl/certs/nedaccess.crt;
ssl_certificate_key /etc/ssl/private/nedaccess.key;
ssl_trusted_certificate /etc/ssl/certs/ca-bundle.crt;

# HSTS header (force HTTPS)
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;

# HTTP to HTTPS redirect
server {
  listen 80;
  server_name nedaccess.today.com.na;
  return 301 https://$server_name$request_uri;
}
```

**Why TLS 1.2+?**
- TLS 1.0/1.1 deprecated (vulnerable)
- TLS 1.2 widely supported
- TLS 1.3 preferred (faster, more secure)

**Perfect Forward Secrecy**:
- ECDHE (Elliptic Curve Diffie-Hellman Ephemeral)
- DHE (Diffie-Hellman Ephemeral)
- Session keys cannot be compromised even if server private key is leaked

**Cipher Suite Breakdown**:
- `ECDHE-RSA-AES256-GCM-SHA384`:
  - ECDHE: Key exchange with forward secrecy
  - RSA: Certificate authentication
  - AES256: Symmetric encryption (256-bit)
  - GCM: Authenticated encryption mode
  - SHA384: Hash function

---

### Database Connection Encryption

**Location**: `backend/src/config/typeorm.ops.ts`

#### MS SQL Server TLS

```typescript
const dataSource = new DataSource({
  type: 'mssql',
  host: process.env.OPS_DB_HOST,
  port: parseInt(process.env.OPS_DB_PORT || '1433'),
  username: process.env.OPS_DB_USER,
  password: process.env.OPS_DB_PASSWORD,
  database: process.env.OPS_DB_NAME,
  extra: {
    options: {
      encrypt: true,                    // Enable TLS encryption
      trustServerCertificate: true,     // Trust self-signed certs (dev)
      enableArithAbort: true
    }
  },
  // ...
});
```

**Environment Configuration**:
```bash
OPS_DB_ENCRYPT=true
LOGS_DB_ENCRYPT=true
```

**Production Recommendation**:
```typescript
extra: {
  options: {
    encrypt: true,
    trustServerCertificate: false,  // Validate server cert
    // Optional: specify CA cert
    // cryptoCredentialsDetails: {
    //   ca: fs.readFileSync('/path/to/ca-cert.pem')
    // }
  }
}
```

---

### API Communication

All API communication over HTTPS:

**Frontend API Client**:
```typescript
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL, // https://nedaccess.today.com.na/api
  withCredentials: true,                  // Send cookies
});
```

**Backend External Requests**:
```typescript
// Keycloak
const response = await axios.post(
  'https://keycloak.paytoday.com.na/realms/...',
  data,
  { httpsAgent: new https.Agent({ rejectUnauthorized: true }) }
);

// AWS Services (SDK handles TLS)
const s3 = new S3Client({
  region: 'af-south-1',
  // SDK enforces HTTPS
});
```

---

## Key Management

### Environment Variables

**Location**: `backend/src/config/env.ts`

#### Required Keys

```bash
# JWT Signing
JWT_SECRET=<min-32-character-random-string>
REFRESH_TOKEN_SECRET=<min-32-character-random-string>

# Encryption Keys
SECRETS_ENC_KEY=<random-string>
FILE_PATH_ENC_KEY=<random-string>
SFTP_ENCRYPTION_KEY=<random-string>

# Certificate/Download Signing
CERTIFICATE_SIGNING_SECRET=<random-string>
DOWNLOAD_SIGNING_SECRET=<random-string>


#### Key Generation

```bash
# Generate cryptographically secure keys
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Or using OpenSSL
openssl rand -hex 32
```

### Key Derivation

**SHA256 Hashing**:

```typescript
function deriveKey(secret: string): Buffer {
  return crypto.createHash('sha256')
    .update(secret)
    .digest()
    .subarray(0, 32);  // First 32 bytes
}
```

**Why derive keys?**
- Ensures consistent 32-byte key length
- Handles variable-length secrets
- Provides key stretching (additional hashing)

### Key Rotation

**JWT Secret Rotation**:

```typescript
// Strategy: Support multiple secrets during rotation
const JWT_SECRETS = [
  process.env.JWT_SECRET,        // Current
  process.env.JWT_SECRET_OLD     // Previous (grace period)
];

function verifyToken(token: string): JwtPayload {
  for (const secret of JWT_SECRETS) {
    try {
      return jwt.verify(token, secret) as JwtPayload;
    } catch (err) {
      continue;
    }
  }
  throw new Error('Invalid token');
}
```

**Rotation Process**:
1. Add new secret to `JWT_SECRET_OLD`
2. Generate new `JWT_SECRET`
3. Deploy with both secrets
4. Wait for all old tokens to expire
5. Remove `JWT_SECRET_OLD`

---

## Database Encryption

### Transparent Data Encryption (TDE)

**SQL Server TDE** (DBA configuration):

```sql
-- Create master key
CREATE MASTER KEY ENCRYPTION BY PASSWORD = '<strong-password>';

-- Create certificate
CREATE CERTIFICATE TDE_Cert WITH SUBJECT = 'TDE Certificate';

-- Create database encryption key
USE NedAccessDB;
CREATE DATABASE ENCRYPTION KEY
WITH ALGORITHM = AES_256
ENCRYPTION BY SERVER CERTIFICATE TDE_Cert;

-- Enable encryption
ALTER DATABASE NedAccessDB SET ENCRYPTION ON;
```

**Benefits**:
- Encrypts entire database at rest
- Transparent to application (no code changes)
- Minimal performance overhead (<3%)
- Protects against physical media theft

**Limitations**:
- Does not encrypt data in memory
- Does not protect against SQL injection
- Requires Enterprise Edition (SQL Server)

### Column-Level Encryption (Not Implemented)

**Potential Implementation**:

```typescript
// Encrypt sensitive columns before storage
async function createUser(data: UserData): Promise<User> {
  const encryptedIdNumber = sealSecret(data.idNumber);
  
  return await AppDataSource.query(
    `INSERT INTO users (id_number_encrypted, ...)
     VALUES (@0, ...)`,
    [encryptedIdNumber, ...]
  );
}

// Decrypt when retrieved
async function getUser(userId: number): Promise<User> {
  const user = await AppDataSource.query(
    'SELECT * FROM users WHERE id = @0',
    [userId]
  );
  
  user.idNumber = openSecret(user.id_number_encrypted);
  return user;
}
```

**Candidates for Column Encryption**:
- National ID numbers
- Bank account numbers
- Tax ID numbers
- Social security numbers

---

## Document Storage

### Database BLOBs (Primary Method)

**Storage**:
```sql
CREATE TABLE kyc_documents (
  id INT IDENTITY(1,1) PRIMARY KEY,
  file_content VARBINARY(MAX) NOT NULL,  -- Binary storage
  file_name NVARCHAR(255),
  mime_type VARCHAR(100),
  file_size INT,
  ...
);

CREATE TABLE application_documents (
  id INT IDENTITY(1,1) PRIMARY KEY,
  file_content VARBINARY(MAX) NOT NULL,
  ...
);
```

**Upload**:
```typescript
async function storeDocument(file: Express.Multer.File): Promise<number> {
  const result = await AppDataSource.query(
    `INSERT INTO kyc_documents (
      file_content, file_name, mime_type, file_size
    ) OUTPUT INSERTED.id
    VALUES (@0, @1, @2, @3)`,
    [
      file.buffer,           // Binary data
      file.originalname,
      file.mimetype,
      file.size
    ]
  );
  
  return result[0].id;
}
```

**Download**:
```typescript
async function retrieveDocument(documentId: number): Promise<Buffer> {
  const result = await AppDataSource.query(
    'SELECT file_content FROM kyc_documents WHERE id = @0',
    [documentId]
  );
  
  if (!result[0]) {
    throw new Error('Document not found');
  }
  
  return result[0].file_content;
}
```

**Why Database Storage?**
- Transactional consistency (document saved with metadata)
- Simplified backup (single database backup)
- Audit trail (database logs all access)
- Access control via SQL permissions
- No file system permissions complexity
- TDE encrypts BLOBs automatically

**Trade-offs**:
- Database size growth
- Memory usage for large files
- Potentially slower than file system
- Requires connection pooling

---

### S3 Storage (Optional/Textract Processing)

**Location**: `backend/src/services/s3Lifecycle.ts`

**Configuration**:
```bash
AWS_TEXTRACT_S3_BUCKET=nedaccess-textract
AWS_TEXTRACT_S3_PREFIX=textract-processing/
LIVENESS_KMS_KEY_ID=arn:aws:kms:af-south-1:...:key/...
```

**Server-Side Encryption**:
```typescript
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const s3Client = new S3Client({
  region: 'af-south-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!
  }
});

async function uploadToS3(
  key: string,
  body: Buffer,
  mimeType: string
): Promise<string> {
  await s3Client.send(new PutObjectCommand({
    Bucket: process.env.AWS_TEXTRACT_S3_BUCKET!,
    Key: key,
    Body: body,
    ContentType: mimeType,
    ServerSideEncryption: 'AES256',  // S3-managed encryption
    // Or use KMS:
    // ServerSideEncryption: 'aws:kms',
    // SSEKMSKeyId: process.env.LIVENESS_KMS_KEY_ID
  }));
  
  return `s3://${bucket}/${key}`;
}
```

**Lifecycle Policy** (auto-cleanup):
```typescript
async function setupLifecyclePolicy(): Promise<void> {
  await s3Client.send(new PutBucketLifecycleConfigurationCommand({
    Bucket: process.env.AWS_TEXTRACT_S3_BUCKET!,
    LifecycleConfiguration: {
      Rules: [{
        Id: 'DeleteAfter7Days',
        Status: 'Enabled',
        Prefix: 'textract-processing/',
        Expiration: { Days: 7 }
      }]
    }
  }));
}
```

---

## Credential Encryption

### AWS Credentials

**Storage**: `aws_credentials` table

```sql
CREATE TABLE aws_credentials (
  id INT IDENTITY(1,1) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  access_key_id VARCHAR(255) NOT NULL,
  secret_access_key TEXT NOT NULL,  -- Encrypted with sealSecret()
  region VARCHAR(50),
  is_active BIT DEFAULT 1,
  created_at DATETIME2 DEFAULT GETDATE()
);
```

**Encryption**:
```typescript
async function saveAwsCredentials(credentials: AwsCredentials): Promise<void> {
  const encryptedSecret = sealSecret(credentials.secretAccessKey);
  
  await AppDataSource.query(
    `INSERT INTO aws_credentials (
      name, access_key_id, secret_access_key, region
    ) VALUES (@0, @1, @2, @3)`,
    [
      credentials.name,
      credentials.accessKeyId,
      encryptedSecret,
      credentials.region
    ]
  );
}

async function getAwsCredentials(id: number): Promise<AwsCredentials> {
  const result = await AppDataSource.query(
    'SELECT * FROM aws_credentials WHERE id = @0',
    [id]
  );
  
  return {
    accessKeyId: result[0].access_key_id,
    secretAccessKey: openSecret(result[0].secret_access_key),
    region: result[0].region
  };
}
```

### Email API Keys

**Storage**: `email_credentials` table

```sql
CREATE TABLE email_credentials (
  id INT IDENTITY(1,1) PRIMARY KEY,
  provider VARCHAR(50) NOT NULL,  -- 'mailgun', 'sendgrid', etc.
  api_key TEXT NOT NULL,          -- Encrypted
  domain VARCHAR(255),
  is_active BIT DEFAULT 1
);
```

**Similar encryption using `sealSecret()` / `openSecret()`**

---

## Certificate Signatures

### KYC Certificate Signing

**Location**: `backend/src/services/certificates.ts`

**HMAC-SHA256 Signature**:

```typescript
import crypto from 'crypto';

function signCertificate(
  certificateId: number,
  kycSessionId: number,
  userId: number
): string {
  const secret = process.env.CERTIFICATE_SIGNING_SECRET!;
  
  const message = `${certificateId}.${kycSessionId}.${userId}`;
  
  const signature = crypto.createHmac('sha256', secret)
    .update(message)
    .digest('hex');
  
  return signature;
}

function verifyCertificateSignature(
  certificateId: number,
  kycSessionId: number,
  userId: number,
  submittedSignature: string
): boolean {
  const expectedSignature = signCertificate(
    certificateId,
    kycSessionId,
    userId
  );
  
  // Timing-safe comparison
  const bufA = Buffer.from(expectedSignature);
  const bufB = Buffer.from(submittedSignature);
  
  return crypto.timingSafeEqual(bufA, bufB);
}
```

**Certificate URL**:
```
https://nedaccess.today.com.na/certificates/123?signature=a1b2c3d4...
```

**Verification Flow**:
1. User requests certificate download
2. Backend extracts certificate ID and signature from URL
3. Backend recalculates expected signature
4. Backend compares signatures (timing-safe)
5. If valid, return certificate PDF
6. If invalid, return 403 Forbidden

**Why HMAC?**
- Provides message authentication
- Prevents certificate URL tampering
- Cannot be forged without secret
- Fast computation
- No public key infrastructure needed

---

## PII Data Protection

### Personally Identifiable Information

**PII Fields in System**:
- Email addresses
- Phone numbers (`cell_phone`)
- National ID numbers (`id_number`)
- Physical addresses (residential, postal)
- Date of birth
- Employer information
- Financial data (income, bank accounts)
- Biometric data (facial images for KYC)

### Protection Mechanisms

**1. Access Control**:
```typescript
// Only authorized roles can view PII
router.get('/users/:id/profile', 
  requireAuth,
  requireOwnerOrRole('admin'),
  getUserProfile
);
```

**2. Audit Logging**:
```typescript
async function accessPii(userId: number, accessor: User): Promise<void> {
  await logSecurityEvent('PII_ACCESS', {
    userId,
    accessorId: accessor.id,
    accessorRoles: accessor.roles,
    timestamp: new Date()
  });
}
```

**3. Data Minimization**:
```typescript
// Return only necessary fields
function sanitizeUserForApi(user: User): PublicUser {
  return {
    id: user.id,
    firstName: user.first_name,
    lastName: user.last_name,
    // Omit: id_number, cell_phone, address, etc.
  };
}
```

**4. Encryption at Rest**:
- Database TDE encrypts all PII
- Sensitive credentials encrypted separately
- Document BLOBs encrypted

**5. Encryption in Transit**:
- All API requests over HTTPS
- Database connections encrypted (TLS)

**6. Data Retention**:
```sql
-- Mark users for deletion after retention period
UPDATE users 
SET marked_for_deletion = 1,
    deletion_scheduled_at = DATEADD(day, 90, GETDATE())
WHERE last_login < DATEADD(year, -5, GETDATE())
  AND is_active = 0;
```

**7. Right to Erasure** (GDPR/POPIA):
```typescript
async function deleteUserData(userId: number): Promise<void> {
  // Pseudonymize PII instead of hard delete (preserve referential integrity)
  await AppDataSource.query(
    `UPDATE users 
     SET email = CONCAT('deleted_', id, '@deleted.local'),
         first_name = 'DELETED',
         last_name = 'DELETED',
         id_number = NULL,
         cell_phone = NULL,
         address = NULL,
         is_active = 0,
         deleted_at = GETDATE()
     WHERE id = @0`,
    [userId]
  );
  
  // Hard delete documents
  await AppDataSource.query(
    'DELETE FROM kyc_documents WHERE user_id = @0',
    [userId]
  );
}
```

---

## Security Best Practices

### Encryption Checklist

- [x] Passwords hashed with bcrypt (cost 12)
- [x] API keys hashed with SHA256
- [x] Secrets encrypted with AES-256-GCM
- [x] SFTP credentials encrypted with AES-256-CBC
- [x] Database connections encrypted (TLS)
- [x] All HTTP traffic over HTTPS (TLS 1.2+)
- [x] Perfect Forward Secrecy enabled
- [x] HSTS header enforced
- [x] Database BLOBs support TDE
- [x] Documents stored as encrypted BLOBs
- [x] Certificate signatures use HMAC-SHA256
- [x] Timing-safe comparisons for secrets
- [x] Key derivation from environment variables
- [x] JWT secrets min 32 characters

### Key Management Checklist

- [x] Keys stored in environment variables
- [x] Keys never committed to version control
- [x] Keys derived to consistent length
- [x] Key rotation strategy defined
- [x] Grace period for old keys during rotation
- [x] Separate keys for different purposes
- [x] Keys generated with cryptographic PRNG

### Data Protection Checklist

- [x] PII encrypted at rest (TDE)
- [x] PII encrypted in transit (HTTPS)
- [x] Access to PII logged
- [x] Data minimization practiced
- [x] Right to erasure implemented
- [x] Data retention policy defined
- [x] Audit trail for PII access

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
