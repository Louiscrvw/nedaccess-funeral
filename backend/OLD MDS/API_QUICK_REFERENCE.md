# NedAccess Integration API - Quick Reference

## 🔑 Authentication

```bash
# Method 1: X-API-Key header (recommended)
curl -H "X-API-Key: sk_your_api_key" https://api.nedaccess.com/integrations/applications

# Method 2: Authorization header
curl -H "Authorization: ApiKey sk_your_api_key" https://api.nedaccess.com/integrations/applications
```

## 📊 Available Scopes

| Scope | What You Can Do |
|-------|-----------------|
| `applications:read` | Query & view submitted applications |
| `applications:write` | Create applications & update status |
| `applications:edit` | Edit application answers & sections |
| `users:read` | View user profiles & KYC data |
| `documents:read` | List application documents |
| `integration:applications:read` | Export applications to CSV |

## 🔥 Most Common Endpoints

### Query Submitted Applications
```bash
GET /integrations/applications?status=SUBMITTED&page=1&limit=50
Scope: applications:read
```

**Response:**
```json
{
  "items": [
    {
      "id": 123,
      "user_email": "john@example.com",
      "product_name": "Personal Loan",
      "status": "SUBMITTED",
      "created_at": "2025-01-15T10:00:00Z"
    }
  ],
  "pagination": { "page": 1, "total": 1234, "hasMore": true }
}
```

### Get Application Details
```bash
GET /integrations/applications/123/details
Scope: applications:read
```

**Returns:**
- Full application data
- All form answers
- Section data
- Documents list
- KYC session & identity data
- Selfie comparison results

### Update Application Status
```bash
PATCH /integrations/applications/123/status
Scope: applications:write
Body: { "status": "APPROVED", "reason": "Verified" }
```

**Valid Statuses:**
`DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `OFFERED`, `ACCEPTED`, `DECLINED`, `REFERRED`, `PENDING_DOCUMENTS`, `COMPLETED`, `CANCELLED`

### Export to CSV
```bash
GET /integrations/applications/export/csv?product=personal_loan
Scope: integration:applications:read
```

Returns downloadable CSV with all application data.

### Get User KYC Data
```bash
GET /integrations/users/user-uuid
Scope: users:read
```

**Returns:**
- User profile (email, phone, KYC status)
- Identity data (name, ID, DOB)
- Contact details
- Address (residential/postal)

## ⚡ Rate Limits

- **100 requests per 15 minutes** per API key
- Response headers show remaining requests
- 429 error when exceeded → implement exponential backoff

## 📋 Query Parameters

### List Applications
```
?status=SUBMITTED           # Filter by status
&product_id=1              # Filter by product
&user_email=john@example.com  # Filter by user
&date_from=2025-01-01      # From date
&date_to=2025-01-31        # To date
&page=1                    # Page number
&limit=50                  # Results per page (max 100)
```

## 🛠️ Admin Endpoints (JWT Auth)

### Create API Key
```bash
POST /admin/api-keys
Body: {
  "name": "Production Integration",
  "scopes": ["applications:read", "applications:write"],
  "expiresInDays": 365
}
```

⚠️ **Key shown ONLY ONCE** - save immediately!

### List API Keys
```bash
GET /admin/api-keys
```

### View Key Usage
```bash
GET /admin/api-keys/1/stats?days=30
```

Returns: total requests, errors, success rate, avg response time, bandwidth

### View Request Logs
```bash
GET /admin/api-keys/1/logs?page=1&limit=50
```

### Revoke Key
```bash
PATCH /admin/api-keys/1/revoke
Body: { "reason": "Security incident" }
```

## 🚨 Common Errors

| Code | Error | Fix |
|------|-------|-----|
| 401 | `api_key_required` | Add X-API-Key header |
| 401 | `invalid_api_key` | Check key is correct & not revoked |
| 403 | `insufficient_scope` | API key needs additional scope |
| 404 | `application_not_found` | Check application ID exists |
| 429 | `rate_limit_exceeded` | Wait & retry with backoff |

## 💡 Quick Examples

### Node.js / JavaScript
```javascript
const fetch = require('node-fetch');

const API_KEY = process.env.NEDACCESS_API_KEY;
const BASE_URL = 'https://api.nedaccess.com/integrations';

async function getSubmittedApplications() {
  const response = await fetch(`${BASE_URL}/applications?status=SUBMITTED`, {
    headers: { 'X-API-Key': API_KEY }
  });
  return response.json();
}

async function getApplicationDetails(id) {
  const response = await fetch(`${BASE_URL}/applications/${id}/details`, {
    headers: { 'X-API-Key': API_KEY }
  });
  return response.json();
}

async function approveApplication(id) {
  const response = await fetch(`${BASE_URL}/applications/${id}/status`, {
    method: 'PATCH',
    headers: {
      'X-API-Key': API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      status: 'APPROVED',
      reason: 'Credit check passed'
    })
  });
  return response.json();
}
```

### Python
```python
import requests
import os

API_KEY = os.getenv('NEDACCESS_API_KEY')
BASE_URL = 'https://api.nedaccess.com/integrations'

def get_submitted_applications():
    headers = {'X-API-Key': API_KEY}
    response = requests.get(f'{BASE_URL}/applications?status=SUBMITTED', headers=headers)
    return response.json()

def get_application_details(app_id):
    headers = {'X-API-Key': API_KEY}
    response = requests.get(f'{BASE_URL}/applications/{app_id}/details', headers=headers)
    return response.json()

def approve_application(app_id):
    headers = {
        'X-API-Key': API_KEY,
        'Content-Type': 'application/json'
    }
    data = {
        'status': 'APPROVED',
        'reason': 'Credit check passed'
    }
    response = requests.patch(f'{BASE_URL}/applications/{app_id}/status', 
                             headers=headers, 
                             json=data)
    return response.json()
```

### C# / .NET
```csharp
using System.Net.Http;
using System.Text.Json;

var apiKey = Environment.GetEnvironmentVariable("NEDACCESS_API_KEY");
var client = new HttpClient();
client.DefaultRequestHeaders.Add("X-API-Key", apiKey);

// Get submitted applications
var response = await client.GetAsync(
    "https://api.nedaccess.com/integrations/applications?status=SUBMITTED"
);
var applications = await response.Content.ReadAsStringAsync();

// Approve application
var updateData = new { status = "APPROVED", reason = "Credit check passed" };
var content = new StringContent(
    JsonSerializer.Serialize(updateData),
    System.Text.Encoding.UTF8,
    "application/json"
);
await client.PatchAsync(
    "https://api.nedaccess.com/integrations/applications/123/status",
    content
);
```

## 🔒 Security Best Practices

✅ **DO:**
- Store keys in environment variables
- Use separate keys for dev/staging/prod
- Grant minimum required scopes
- Monitor usage & set alerts
- Rotate keys periodically (6-12 months)

❌ **DON'T:**
- Hardcode keys in source code
- Commit keys to version control
- Share keys via email/chat
- Use production keys in development
- Grant unnecessary scopes

## 📚 Full Documentation

See `THIRD_PARTY_INTEGRATION_GUIDE.md` for complete documentation including:
- Detailed endpoint specs
- Advanced query options
- Audit logging details
- Pagination strategies
- Error handling patterns
- Privacy & PII protection

## 🆘 Support

- **API Keys:** Admin users can create via `/admin/api-keys`
- **Technical Support:** Contact your account manager
- **Rate Limit Increases:** Contact support with use case

---

**Base URLs:**
- Staging: `https://staging.nedaccess.com/integrations`
- Production: `https://api.nedaccess.com/integrations`

**API Version:** 1.0.0

