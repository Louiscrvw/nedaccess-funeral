# Agent Profile System - Implementation Summary

## Overview

The Agent Profile System is a flexible, extensible system that allows:
- **Admins** to define what profile fields agents should fill in (field templates)
- **Agents** to fill in their profile values
- **Forms** to automatically prefill consultant fields from agent profile data using the `prefillFrom` property

This system was designed to be dynamic so new fields can be added in the future without code changes.

---

## Database Schema

### Table 1: `agent_profile_field_definitions`

Stores the template of fields that agents can fill in (admin-managed):

```sql
CREATE TABLE agent_profile_field_definitions (
  id BIGINT IDENTITY(1,1) PRIMARY KEY,
  field_key NVARCHAR(100) NOT NULL,
  field_label NVARCHAR(255) NOT NULL,
  field_type NVARCHAR(50) NOT NULL DEFAULT 'text',  -- text, dropdown, boolean, date, numeric
  options_category NVARCHAR(100) NULL,              -- For dropdowns, references lookups table
  required BIT NOT NULL DEFAULT 0,
  helper_text NVARCHAR(500) NULL,
  display_order INT NOT NULL DEFAULT 0,
  active BIT NOT NULL DEFAULT 1,
  created_at DATETIME2 DEFAULT GETUTCDATE(),
  updated_at DATETIME2 DEFAULT GETUTCDATE(),
  CONSTRAINT uq_agent_profile_field_key UNIQUE (field_key)
);
```

### Table 2: `agent_profile_values`

Stores actual values for each agent:

```sql
CREATE TABLE agent_profile_values (
  id BIGINT IDENTITY(1,1) PRIMARY KEY,
  user_id BIGINT NOT NULL,
  field_key NVARCHAR(100) NOT NULL,
  field_value NVARCHAR(MAX) NULL,
  created_at DATETIME2 DEFAULT GETUTCDATE(),
  updated_at DATETIME2 DEFAULT GETUTCDATE(),
  CONSTRAINT fk_agent_profile_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT uq_agent_profile_user_field UNIQUE (user_id, field_key)
);

-- Index for faster lookups
CREATE INDEX idx_agent_profile_values_user_id ON agent_profile_values (user_id);
```

---

## Initial Field Definitions (Seed Data)

The migration seeds these initial fields:

| field_key | field_label | field_type | options_category | required |
|-----------|-------------|------------|------------------|----------|
| `consultant_name` | Consultant Name | text | - | Yes |
| `consultant_phone` | Consultant Phone | text | - | Yes |
| `consultant_email` | Consultant Email | text | - | Yes |
| `namfisa_registered` | NAMFISA Registered? | dropdown | yes_no | Yes |
| `namfisa_license` | NAMFISA License Number | text | - | No |

---

## Backend Implementation

### Migration File

**Location:** `backend/src/migrations/ops/20251201120000-CreateAgentProfileTables.ts`

- Creates both tables
- Seeds initial field definitions
- Creates index for performance

### Query Functions

**Location:** `backend/src/queries/agentProfiles.ts`

```typescript
// Field Definition Queries
getFieldDefinitions(activeOnly?: boolean): Promise<AgentProfileFieldDefinition[]>
getFieldDefinitionByKey(key: string): Promise<AgentProfileFieldDefinition | null>
getFieldDefinitionById(id: number): Promise<AgentProfileFieldDefinition | null>
createFieldDefinition(data): Promise<{ id: number }>
updateFieldDefinition(id, data): Promise<void>
deleteFieldDefinition(id): Promise<void>  // Soft delete (sets active = 0)

// Agent Profile Value Queries
getAgentProfileValues(userId: number): Promise<AgentProfileValue[]>
getAgentProfileValue(userId, fieldKey): Promise<AgentProfileValue | null>
upsertAgentProfileValue(userId, fieldKey, value): Promise<void>
bulkUpsertAgentProfileValues(userId, values): Promise<void>
deleteAgentProfileValue(userId, fieldKey): Promise<void>

// Combined Queries
getAgentProfileForPrefill(userId): Promise<Record<string, string | null>>
getAgentProfileWithDefinitions(userId): Promise<{ definitions, values }>
```

---

## API Endpoints

### Agent Routes (Self-Service)

**Location:** `backend/src/routes/agentProfile.ts`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/agent/profile` | Get field definitions + agent's values | Agent |
| PATCH | `/agent/profile` | Update agent's profile values (bulk) | Agent |
| GET | `/agent/profile/prefill` | Get values as key-value map for form prefill | Agent |

**Example: GET /agent/profile Response**
```json
{
  "definitions": [
    {
      "id": 1,
      "field_key": "consultant_name",
      "field_label": "Consultant Name",
      "field_type": "text",
      "required": true,
      "display_order": 1
    }
    // ... more fields
  ],
  "values": {
    "consultant_name": "John Smith",
    "consultant_phone": "+264 81 123 4567",
    "namfisa_registered": "yes",
    "namfisa_license": "NAM-12345"
  }
}
```

**Example: PATCH /agent/profile Request**
```json
{
  "values": {
    "consultant_phone": "+264 81 999 8888",
    "namfisa_license": "NAM-67890"
  }
}
```

### Admin Routes (Management)

**Location:** `backend/src/routes/admin.agentProfiles.ts`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/admin/agent-profile-fields` | List all field definitions | Admin/Ops |
| POST | `/admin/agent-profile-fields` | Create new field definition | Admin |
| PATCH | `/admin/agent-profile-fields/:id` | Update field definition | Admin |
| DELETE | `/admin/agent-profile-fields/:id` | Soft delete field | Admin |
| GET | `/admin/agents/:userId/profile` | View an agent's profile | Admin/Ops |
| PATCH | `/admin/agents/:userId/profile` | Edit an agent's profile | Admin |
| GET | `/admin/agents/with-profiles` | List all agents with profile completion | Admin/Ops |

**Example: GET /admin/agents/with-profiles Response**
```json
{
  "agents": [
    {
      "id": 42,
      "email": "agent@example.com",
      "username": "agent1",
      "profileCompletion": {
        "total": 5,
        "filled": 4,
        "percentage": 80,
        "missingRequired": ["consultant_email"]
      }
    }
  ]
}
```

**Example: POST /admin/agent-profile-fields Request**
```json
{
  "field_key": "branch_code",
  "field_label": "Branch Code",
  "field_type": "text",
  "required": true,
  "helper_text": "Your assigned branch code",
  "display_order": 6
}
```

---

## Frontend Implementation

### API Client

**Location:** `frontend/src/lib/api.ts`

```typescript
// Agent-facing API
export const AgentProfileApi = {
  getProfile: () => api.get<AgentProfileResponse>('/agent/profile'),
  updateProfile: (values: Record<string, string | null>) =>
    api.patch('/agent/profile', { values }),
  getPrefill: () => api.get<AgentProfilePrefillResponse>('/agent/profile/prefill'),
};

// Admin-facing API
export const AdminAgentProfileApi = {
  listFieldDefinitions: (activeOnly?: boolean) =>
    api.get('/admin/agent-profile-fields', { params: { activeOnly } }),
  createFieldDefinition: (data) => api.post('/admin/agent-profile-fields', data),
  updateFieldDefinition: (id, data) => api.patch(`/admin/agent-profile-fields/${id}`, data),
  deleteFieldDefinition: (id) => api.delete(`/admin/agent-profile-fields/${id}`),
  getAgentProfile: (userId) => api.get(`/admin/agents/${userId}/profile`),
  updateAgentProfile: (userId, values) =>
    api.patch(`/admin/agents/${userId}/profile`, { values }),
  listAgentsWithProfiles: () => api.get('/admin/agents/with-profiles'),
};
```

---

## Form Integration (Prefill)

### Form JSON `prefillFrom` Property

Fields in form definitions can reference agent profile data using `prefillFrom`:

**Location:** `backend/src/Funeral Cover.json` (consultant section)

```json
{
  "key": "consultant",
  "title": "Consultant Details",
  "fields": [
    {
      "key": "phone",
      "label": "Consultant Phone",
      "type": "text",
      "prefillFrom": "agent_profile.consultant_phone"
    },
    {
      "key": "email",
      "label": "Consultant Email",
      "type": "text",
      "prefillFrom": "agent_profile.consultant_email"
    },
    {
      "key": "namfisa_registered",
      "label": "Namfisa Registered?",
      "type": "dropdown",
      "optionsCategory": "yes_no",
      "required": true,
      "prefillFrom": "agent_profile.namfisa_registered"
    },
    {
      "key": "namfisa_license",
      "label": "Namfisa License Number",
      "type": "text",
      "prefillFrom": "agent_profile.namfisa_license",
      "visibleWhen": {
        "all": [
          { "fieldKey": "consultant.namfisa_registered", "operator": "eq", "value": "yes" }
        ]
      }
    }
  ]
}
```

### Prefill Logic in Application Wizard

**Location:** `frontend/src/pages/AgentApplicationWizardPage.tsx`

When creating a new application, the wizard:
1. Fetches agent profile using `AgentProfileApi.getProfile()`
2. Iterates through form schema fields looking for `prefillFrom` starting with `agent_profile.`
3. Extracts the profile key (e.g., `consultant_phone`) and looks up the value
4. Populates form data with matched values

```typescript
const prefillFromAgentProfile = useCallback(async (formSchema: FormJson) => {
  const agentProfile = await AgentProfileApi.getProfile();
  const agentProfileValues = agentProfile.values || {};
  
  for (const section of formSchema.schema.sections) {
    for (const field of section.fields) {
      if (field.prefillFrom?.startsWith('agent_profile.')) {
        const profileKey = field.prefillFrom.replace('agent_profile.', '');
        const value = agentProfileValues[profileKey];
        
        if (value !== undefined && value !== null && value !== '') {
          setFormData(prev => ({
            ...prev,
            [`${section.key}.${field.key}`]: value
          }));
        }
      }
    }
  }
}, []);
```

---

## Architecture Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                    ADMIN MANAGES FIELDS                         │
│  - Create/update/delete field definitions                       │
│  - View agent profile completion status                         │
│  - Edit agent profiles directly                                 │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│              AGENT FILLS PROFILE (Agent Profile Page)           │
│  - Dynamic form rendered from field definitions                 │
│  - Validation based on required/field_type                      │
│  - Values saved to agent_profile_values table                   │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│              AGENT CREATES APPLICATION                          │
│  - Application wizard loads form schema                         │
│  - Fetches agent profile values                                 │
│  - Matches prefillFrom fields to profile values                 │
│  - Auto-populates consultant section fields                     │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                  FORM SHOWS PREFILLED DATA                      │
│  - Consultant phone, email, NAMFISA info auto-filled            │
│  - Agent can modify if needed                                   │
│  - Submit with accurate, consistent agent details               │
└─────────────────────────────────────────────────────────────────┘
```

---

## Files Created/Modified

| File | Action | Description |
|------|--------|-------------|
| `backend/src/migrations/ops/20251201120000-CreateAgentProfileTables.ts` | Created | Database tables + seed data |
| `backend/src/queries/agentProfiles.ts` | Created | All query functions |
| `backend/src/queries/index.ts` | Modified | Export new module |
| `backend/src/routes/agentProfile.ts` | Created | Agent self-service routes |
| `backend/src/routes/admin.agentProfiles.ts` | Created | Admin management routes |
| `backend/src/routes/admin.ts` | Modified | Mount admin.agentProfiles router |
| `backend/src/routes/index.ts` | Modified | Register agent profile router |
| `backend/src/queries/users.ts` | Modified | Added `getUsersByRole()` function |
| `frontend/src/lib/api.ts` | Modified | Added `AgentProfileApi` and `AdminAgentProfileApi` |
| `backend/src/Funeral Cover.json` | Modified | Added `prefillFrom` to consultant fields |
| `frontend/src/pages/AgentApplicationWizardPage.tsx` | Modified | Added prefill logic |

---

## Validation Rules

### Field Definition Creation
- `field_key`: Lowercase letters, numbers, underscores only (regex: `/^[a-z][a-z0-9_]*$/`)
- `field_key`: Must be unique
- `field_type`: Must be one of: `text`, `dropdown`, `boolean`, `date`, `numeric`
- `options_category`: If field_type is `dropdown`, should reference existing lookup category

### Profile Value Updates
- All submitted field keys must exist in field definitions
- Required fields cannot be set to null or empty string
- Values are stored as strings (NVARCHAR(MAX))

---

## Security

| Operation | Required Role |
|-----------|---------------|
| View/edit own profile | `agent` |
| List field definitions | `admin` or `ops` |
| Create/update/delete field definitions | `admin` only |
| View any agent's profile | `admin` or `ops` |
| Edit any agent's profile | `admin` only |
| List agents with completion status | `admin` or `ops` |

---

## Extensibility

### Adding New Fields

Admins can add new fields via the API without any code changes:

```json
POST /admin/agent-profile-fields
{
  "field_key": "branch_code",
  "field_label": "Branch Code",
  "field_type": "text",
  "required": true,
  "helper_text": "Your assigned branch code",
  "display_order": 6
}
```

### Using New Fields in Forms

After creating a field definition, update form JSON to use it:

```json
{
  "key": "branch_code",
  "label": "Branch Code",
  "type": "text",
  "prefillFrom": "agent_profile.branch_code"
}
```

---

## Testing the Implementation

1. **Create/Login as Admin** - Go to admin panel
2. **View Field Definitions** - Check `/admin/agent-profile-fields`
3. **Create a Test Agent** - Register a user with agent role
4. **Agent Fills Profile** - Login as agent, navigate to profile page, fill in details
5. **Create Application** - Start a new Funeral Cover application
6. **Verify Prefill** - Check that consultant section fields are auto-populated
7. **Admin View** - Return to admin, view agent's profile and completion status






























