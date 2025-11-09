# NedAccess Backend Documentation Index

**Complete backend API and architecture documentation**

---

## 📚 Documentation Files

### 1. API Reference
**File:** `BACKEND_API_DOCUMENTATION.md`

**What's Inside:**
- Complete API endpoint reference
- Request/response formats
- Authentication methods
- Error codes
- Rate limiting
- Examples for every endpoint

**Use This For:**
- Frontend integration
- Third-party integrations
- API testing
- Client SDK development

**Key Sections:**
- Authentication & Authorization
- KYC (User & Agent)
- Profile Management
- Applications
- Documents & Uploads
- Forms & Products
- Admin Endpoints
- Integration API

---

### 2. Flows & Architecture
**File:** `BACKEND_FLOWS_AND_ARCHITECTURE.md`

**What's Inside:**
- System architecture diagrams
- Complete workflow flows
- Data model overview
- Security architecture
- Performance considerations
- Deployment architecture

**Use This For:**
- Understanding the system
- Architecture decisions
- Debugging issues
- Planning enhancements
- Security audits

**Key Sections:**
- System Architecture
- Authentication Flow
- KYC Flows (User & Agent)
- Application Submission
- Document Upload
- Data Model
- Security Architecture

---

## 🚀 Quick Start

### For Frontend Developers

**Start Here:** `BACKEND_API_DOCUMENTATION.md`

**You Need:**
1. Base URL: `https://nedaccess.today.com.na/api`
2. Authentication: JWT Bearer tokens
3. Get token: `POST /auth/login`
4. Use token: `Authorization: Bearer <token>`

**Common Flows:**
```
1. Login → /auth/login
2. Check KYC → /kyc/status
3. Get Forms → /products/:key/form
4. Submit App → /applications (POST)
5. Upload Docs → /uploads (POST)
```

---

### For Backend Developers

**Start Here:** `BACKEND_FLOWS_AND_ARCHITECTURE.md`

**Key Files:**
- `backend/src/routes/` - API route definitions
- `backend/src/services/` - Business logic
- `backend/src/middleware/` - Auth, validation, etc.
- `backend/src/config/` - Configuration

**Common Tasks:**
```
1. Add Endpoint → Create route file
2. Add Middleware → middleware/ directory
3. Add Service → services/ directory
4. Update Schema → TypeORM entities
5. Run Migration → yarn typeorm migration:create
```

---

### For Integration Partners

**Start Here:** `BACKEND_API_DOCUMENTATION.md` → "Integrations"

**You Need:**
1. API Key from admin
2. Base URL: `https://nedaccess.today.com.na/api`
3. Header: `X-API-Key: sk_prod_xxxxx`

**Common Endpoints:**
```
1. List Apps → GET /integrations/applications
2. Get App → GET /integrations/applications/:id
3. Download Doc → GET /integrations/applications/:id/documents/:docId/download
4. Get Temp URL → POST /integrations/applications/:id/documents/:docId/link
```

---

### For DevOps/Admins

**Start Here:** `BACKEND_FLOWS_AND_ARCHITECTURE.md` → "Deployment Architecture"

**Also See:**
- `PRODUCTION_DEPLOYMENT_GUIDE.md`
- `PROD_QUICK_REFERENCE.md`

**Key Operations:**
```
1. Deploy → /var/www/nedaccess.today.com.na/deploy-production.sh v1.x.x
2. Check Status → pm2 status
3. View Logs → pm2 logs backend-production
4. Health Check → curl https://nedaccess.today.com.na/api/healthz
5. Rollback → Deploy previous tag
```

---

## 📖 Documentation Map

### By User Role

**Frontend Developer:**
```
BACKEND_API_DOCUMENTATION.md
  └─> Authentication
  └─> KYC Endpoints
  └─> Applications
  └─> Profile
  └─> Documents
```

**Backend Developer:**
```
BACKEND_FLOWS_AND_ARCHITECTURE.md
  └─> System Architecture
  └─> Authentication Flow
  └─> KYC Flows
  └─> Data Model

+ Source Code
  └─> backend/src/routes/
  └─> backend/src/services/
  └─> backend/src/middleware/
```

**Integration Partner:**
```
BACKEND_API_DOCUMENTATION.md
  └─> Integrations Section
  └─> Authentication (API Keys)
  └─> Common Response Codes
  └─> Rate Limiting
```

**DevOps Engineer:**
```
BACKEND_FLOWS_AND_ARCHITECTURE.md
  └─> System Architecture
  └─> Deployment Architecture
  └─> Security Architecture

PRODUCTION_DEPLOYMENT_GUIDE.md
  └─> Deployment Process
  └─> Monitoring
  └─> Troubleshooting
```

**Product Manager:**
```
BACKEND_FLOWS_AND_ARCHITECTURE.md
  └─> User Self-Service KYC Flow
  └─> Agent-Driven KYC Flow
  └─> Application Submission Flow
  └─> Profile Management Flow
```

---

## 🔍 Find What You Need

### I Want To...

**...understand how authentication works**
→ `BACKEND_FLOWS_AND_ARCHITECTURE.md` → "Authentication Flow"

**...integrate with the API**
→ `BACKEND_API_DOCUMENTATION.md` → "Integrations (API Keys)"

**...understand the KYC process**
→ `BACKEND_FLOWS_AND_ARCHITECTURE.md` → "User Self-Service KYC Flow" or "Agent-Driven KYC Flow"

**...see all API endpoints**
→ `BACKEND_API_DOCUMENTATION.md` → Table of Contents

**...understand the database structure**
→ `BACKEND_FLOWS_AND_ARCHITECTURE.md` → "Data Model"

**...deploy to production**
→ `PRODUCTION_DEPLOYMENT_GUIDE.md`

**...troubleshoot an issue**
→ `BACKEND_FLOWS_AND_ARCHITECTURE.md` → "Monitoring & Observability"
→ `PROD_QUICK_REFERENCE.md` → Commands

**...add a new feature**
→ `BACKEND_FLOWS_AND_ARCHITECTURE.md` → "System Architecture"
→ Review existing flows
→ Follow similar patterns

---

## 📋 API Endpoint Quick Reference

### Authentication
```
POST   /auth/register          Register new user
POST   /auth/login             Login (get JWT)
POST   /auth/refresh           Refresh access token
POST   /auth/logout            Logout
GET    /auth/verify-email      Verify email
POST   /auth/forgot-password   Request password reset
POST   /auth/reset-password    Reset password
```

### KYC - User Self-Service
```
POST   /kyc/liveness/start           Start liveness
GET    /kyc/liveness/:id/result      Get liveness result
POST   /kyc/identity/verify          Submit identity
GET    /kyc/status                   Get KYC status
GET    /kyc/documents                List KYC docs
GET    /kyc/documents/:id/content    Download KYC doc
```

### KYC - Agent
```
POST   /agents/kyc/run               Run KYC for client
GET    /agents/kyc/sessions          List KYC sessions
```

### Profile
```
GET    /profile/completeness         Check completeness
GET    /profile/complete             Get full profile
PUT    /profile/identity             Update identity
PUT    /profile/contact              Update contact
POST   /profile/addresses            Add address
PUT    /profile/employment           Update employment
```

### Applications
```
POST   /applications                 Create application
GET    /applications                 List applications
GET    /applications/:id             Get application
PUT    /applications/:id/answers     Save answers
POST   /applications/:id/submit      Submit application
POST   /applications/:id/cancel      Cancel application
GET    /applications/:id/prefill     Get prefill data
```

### Documents
```
POST   /uploads                              Upload temp file
POST   /applications/:id/documents           Register document
GET    /applications/:id/documents           List documents
GET    /applications/:id/documents/:id/content  Download
```

### Forms & Products
```
GET    /products                     List products
GET    /products/:key/form           Get form definition
GET    /forms/:key/prefill           Get prefill data
```

### Integrations (API Key)
```
GET    /integrations/applications                        List apps
GET    /integrations/applications/:id                    Get app
GET    /integrations/applications/:id/documents/:id/download  Download
POST   /integrations/applications/:id/documents/:id/link      Get signed URL
```

### Admin
```
GET    /admin/users                  List users
GET    /admin/users/:id              Get user details
PUT    /admin/applications/:id/status  Update status
GET    /healthz/aws                  AWS health check
```

---

## 🔐 Authentication Quick Reference

### User Login (JWT)
```bash
curl -X POST https://nedaccess.today.com.na/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"password"}'
```

**Response:**
```json
{
  "accessToken": "eyJhbGc...",
  "refreshToken": "eyJhbGc...",
  "user": {...}
}
```

**Use Token:**
```bash
curl https://nedaccess.today.com.na/api/profile \
  -H "Authorization: Bearer eyJhbGc..."
```

### API Key (Integration)
```bash
curl https://nedaccess.today.com.na/api/integrations/applications \
  -H "X-API-Key: sk_prod_xxxxxxxxxxxxx"
```

---

## 🎯 Common Use Cases

### Use Case 1: User Signs Up & Completes KYC
```
1. POST /auth/register → Get user ID
2. POST /auth/login → Get JWT
3. POST /kyc/liveness/start → Start liveness
4. GET /kyc/liveness/:id/result → Check result
5. POST /uploads (3 times) → Upload docs
6. POST /kyc/identity/verify → Submit KYC
7. GET /kyc/status → Check if PASSED
```

### Use Case 2: Agent KYCs a Client
```
1. POST /auth/login (agent) → Get agent JWT
2. POST /agents/clients → Create client
3. POST /uploads (2 times) → Upload client docs
4. POST /agents/kyc/run → Submit KYC with details
5. Client is instantly KYC'd (PASSED)
```

### Use Case 3: User Submits Application
```
1. POST /auth/login → Get JWT
2. GET /kyc/status → Verify KYC PASSED
3. GET /products/:key/form → Get form
4. POST /applications → Create draft
5. GET /applications/:id/prefill → Get prefill
6. PUT /applications/:id/answers → Save (auto-save)
7. POST /uploads → Upload documents
8. POST /applications/:id/documents → Attach docs
9. POST /applications/:id/submit → Submit
```

### Use Case 4: Integration Fetches Applications
```
1. GET /integrations/applications → List all apps
2. GET /integrations/applications/:id → Get specific app
3. POST /integrations/applications/:id/documents/:id/link → Get signed URL
4. Use signed URL to download document
```

---

## 📊 System Status

**Check System Health:**
```bash
# Basic health
curl https://nedaccess.today.com.na/api/healthz

# AWS services (requires admin auth)
curl https://nedaccess.today.com.na/api/healthz/aws \
  -H "Authorization: Bearer <admin_token>"
```

**Check Backend Logs:**
```bash
ssh -i ~/.ssh/id_ed25519_prod nedaccessprodww1@102.218.213.62
pm2 logs backend-production
```

---

## 🆘 Troubleshooting

### Common Issues

**Issue: 401 Unauthorized**
→ Check JWT token is valid and not expired
→ Check Authorization header format

**Issue: 403 Forbidden**
→ Check user has required role
→ Check resource ownership

**Issue: 404 Not Found**
→ Check resource ID exists
→ Check user has access to resource

**Issue: 429 Too Many Requests**
→ Rate limit exceeded
→ Wait and retry
→ Use backoff strategy

**Issue: 500 Internal Server Error**
→ Check backend logs: `pm2 logs backend-production`
→ Check database connectivity
→ Check AWS service health

---

## 📞 Support

For questions or issues:
- **Backend Issues:** Check logs first
- **API Questions:** See `BACKEND_API_DOCUMENTATION.md`
- **Architecture Questions:** See `BACKEND_FLOWS_AND_ARCHITECTURE.md`
- **Deployment Issues:** See `PRODUCTION_DEPLOYMENT_GUIDE.md`

---

## 🔄 Documentation Updates

**Last Updated:** 2025-11-07  
**Version:** 1.0.0

**Recent Changes:**
- Complete API documentation created
- Architecture flows documented
- Integration guide added
- Production deployment documented

---

## ✅ Documentation Checklist

When updating documentation:
- [ ] Update API endpoint docs
- [ ] Update flow diagrams
- [ ] Update code examples
- [ ] Update version number
- [ ] Update "Last Updated" date
- [ ] Test all example code
- [ ] Update changelog

---

**You now have complete backend documentation!** 🎉

Choose the right document for your needs and get started!


