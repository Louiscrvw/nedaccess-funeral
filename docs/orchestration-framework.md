# API-Driven Form Orchestration Framework

## Overview

This framework enables forms to integrate with external APIs throughout the user journey. It provides a clean separation between form logic and API orchestration, with reusable patterns for future products.

## Architecture

### Backend Components

1. **Base Orchestrator** (`backend/src/orchestrators/base.ts`)
   - Abstract class for all orchestrators
   - Provides metadata management helpers
   - Standardized response format

2. **Orchestrator Registry** (`backend/src/orchestrators/registry.ts`)
   - Central registry for all orchestrators
   - Maps orchestrator keys to instances

3. **Orchestration Endpoint** (`backend/src/routes/orchestration.ts`)
   - Generic POST `/orchestrate/:orchestratorKey/:action`
   - Handles authentication and authorization
   - Routes requests to registered orchestrators

4. **Metadata Endpoints** (`backend/src/routes/applications.metadata.ts`)
   - GET `/applications/:id/metadata` - Fetch API state
   - PATCH `/applications/:id/metadata` - Update API state
   - DELETE `/applications/:id/metadata` - Clear API state (admin)

### Frontend Components

1. **OrchestrationApi** (`frontend/src/lib/api.ts`)
   - `execute(key, action, appId, params)` - Execute orchestration action
   - `getInfo(key)` - Get orchestrator information

2. **MetadataApi** (`frontend/src/lib/api.ts`)
   - `get(appId)` - Fetch metadata
   - `update(appId, updates)` - Update metadata
   - `clear(appId)` - Clear metadata

3. **useOrchestration Hook** (`frontend/src/hooks/useOrchestration.ts`)
   - Manages orchestration state
   - Provides `executeAction` function
   - Syncs metadata with backend

### Database Schema

- **applications.api_metadata** (NVARCHAR(MAX), nullable)
- **agent_applications.api_metadata** (TEXT, nullable)

Stores JSON-serialized API state (quotes, IDs, references, etc.)

## Usage Guide

### Creating a New Orchestrator

```typescript
// backend/src/orchestrators/myProduct.ts
import { BaseOrchestrator, OrchestratorContext, OrchestratorResponse } from './base';

export class MyProductOrchestrator extends BaseOrchestrator {
  productKey = 'my_product';

  async executeAction(
    action: string,
    context: OrchestratorContext,
    params: Record<string, any>
  ): Promise<OrchestratorResponse> {
    switch (action) {
      case 'loadData':
        return await this.loadData(context);
      case 'validateInput':
        return await this.validateInput(context, params);
      default:
        throw new Error(`Unknown action: ${action}`);
    }
  }

  private async loadData(context: OrchestratorContext): Promise<OrchestratorResponse> {
    // Call external API
    const data = await externalApi.fetchData();
    
    // Return data and save to metadata
    return this.success(
      { data },
      { dataLoadedAt: new Date().toISOString(), data }
    );
  }

  private async validateInput(
    context: OrchestratorContext,
    params: any
  ): Promise<OrchestratorResponse> {
    // Validate against API
    const result = await externalApi.validate(params.value);
    
    if (!result.valid) {
      return this.error([{ field: params.fieldKey, message: result.error }]);
    }
    
    return this.success({ valid: true });
  }
}
```

### Registering the Orchestrator

```typescript
// backend/src/orchestrators/index.ts
import { MyProductOrchestrator } from './myProduct';
import { registerOrchestrator } from './registry';

export function registerAllOrchestrators(): void {
  console.log('🔄 Registering orchestrators...');
  
  registerOrchestrator('my_product', new MyProductOrchestrator());
  registerOrchestrator('nedbank_funeral', new NedbankFuneralCoverOrchestrator());
  
  console.log('✅ All orchestrators registered');
}
```

### Using in Frontend Forms

#### Basic Usage with Hook

```tsx
import { useOrchestration } from '../hooks/useOrchestration';

function MyFormPage() {
  const applicationId = useParams().applicationId;
  
  const { metadata, executeAction, isExecuting } = useOrchestration({
    applicationId: Number(applicationId),
    orchestratorKey: 'my_product',
    loadMetadata: true, // Auto-load metadata on mount
  });

  const handleLoadData = async () => {
    try {
      const result = await executeAction('loadData');
      console.log('Data:', result.data);
      // metadata is automatically updated with result.metadata
    } catch (error) {
      console.error('Action failed:', error);
    }
  };

  return (
    <div>
      <button onClick={handleLoadData} disabled={isExecuting}>
        Load Data
      </button>
      {metadata.dataLoadedAt && (
        <p>Data loaded at: {metadata.dataLoadedAt}</p>
      )}
    </div>
  );
}
```

### Form JSON Integration

#### Field-Level API Configuration

```json
{
  "key": "cover_amount",
  "label": "Cover Amount",
  "type": "number",
  "apiConfig": {
    "validateApi": {
      "orchestrator": "nedbank_funeral",
      "action": "validateCoverAmount",
      "debounceMs": 800
    },
    "onChangeApi": {
      "orchestrator": "nedbank_funeral",
      "action": "updateCalculations"
    },
    "prefillApi": {
      "orchestrator": "nedbank_funeral",
      "action": "getDefaultCover",
      "mapping": "defaultCover"
    }
  }
}
```

#### Section-Level API Configuration

```json
{
  "key": "quote_review",
  "title": "Review Your Quote",
  "apiConfig": {
    "onEnter": {
      "orchestrator": "nedbank_funeral",
      "action": "generateQuote"
    },
    "onExit": {
      "orchestrator": "nedbank_funeral",
      "action": "acceptQuote"
    }
  },
  "fields": [...]
}
```

## Nedbank Funeral Cover Implementation

### API Flow

1. **Load Accounts** - Fetch user's bank accounts for debit order
2. **Get Max Dependants** - Determine maximum dependants based on plan
3. **Get Cover Ranges** - Min/max cover amounts for validation
4. **Validate Cover** - Real-time validation against API
5. **Generate Quote** - Create quote with premiums
6. **Accept Quote** - Accept selected premium option
7. **Issue Policy** - Final policy issuance

### State Management

API state is stored in `api_metadata`:

```json
{
  "accounts": [...],
  "maxDependants": 29,
  "quoteId": "Q-12345",
  "quotePremiums": {
    "nedbank": 450,
    "nonNedbank": 500
  },
  "quoteAccepted": true,
  "policyId": "P-67890",
  "policyIssuedAt": "2025-11-12T10:30:00Z"
}
```

### Configuration

#### Environment Variables

```bash
# Nedbank API Configuration
NEDBANK_API_BASE_URL=https://api.nedbank.com.na
NEDBANK_API_KEY=your_api_key_here
NEDBANK_API_TIMEOUT_MS=30000
NEDBANK_API_ENABLED=true
```

## Integration Points (To Be Completed)

### 1. FieldRenderer API Integration

**File**: `frontend/src/components/FieldRenderer.tsx`

**Required Changes**:
- Accept `executeAction` function from parent
- Implement `prefillApi` on component mount
- Implement `validateApi` on blur (with debouncing)
- Implement `onChangeApi` on value change

**Example Implementation**:

```tsx
// Add to FieldRenderer props
interface FieldRendererProps {
  // ... existing props
  executeAction?: (action: string, params?: any) => Promise<any>;
}

// In FieldRenderer component
useEffect(() => {
  if (field.apiConfig?.prefillApi && executeAction) {
    executeAction(field.apiConfig.prefillApi.action)
      .then(result => {
        const value = getValueFromMapping(result, field.apiConfig.prefillApi.mapping);
        setValue(name, value);
      });
  }
}, [field.apiConfig?.prefillApi]);

// On blur handler
const handleBlur = useDebouncedCallback(async (value) => {
  if (field.apiConfig?.validateApi && executeAction) {
    try {
      await executeAction(field.apiConfig.validateApi.action, { value, fieldKey: name });
    } catch (error) {
      setError(name, { message: error.message });
    }
  }
}, field.apiConfig?.validateApi?.debounceMs || 500);
```

### 2. Section Lifecycle Hooks

**File**: `frontend/src/pages/ApplicationFormPage.tsx` or equivalent

**Required Changes**:
- Call `section.apiConfig.onEnter` when section becomes active
- Call `section.apiConfig.onExit` before moving to next section

**Example Implementation**:

```tsx
// In section navigation logic
const handleSectionChange = async (newSectionIndex: number) => {
  const currentSection = sections[activeSectionIndex];
  const nextSection = sections[newSectionIndex];

  // Call onExit for current section
  if (currentSection?.apiConfig?.onExit && executeAction) {
    try {
      await executeAction(currentSection.apiConfig.onExit.action);
    } catch (error) {
      // Handle error - maybe prevent navigation
      console.error('Section exit action failed:', error);
      return;
    }
  }

  // Navigate to new section
  setActiveSectionIndex(newSectionIndex);

  // Call onEnter for next section
  if (nextSection?.apiConfig?.onEnter && executeAction) {
    try {
      await executeAction(nextSection.apiConfig.onEnter.action);
    } catch (error) {
      console.error('Section enter action failed:', error);
      // Continue anyway, show error to user
    }
  }
};
```

### 3. Form JSON Updates

**File**: `backend/src/Funeral Cover_TCS.json`

Add `apiConfig` to relevant sections and fields as shown in the examples above.

## Testing

### Unit Tests

Test orchestrator actions with mocked API responses:

```typescript
// backend/src/orchestrators/__tests__/nedbankFuneralCover.test.ts
import { NedbankFuneralCoverOrchestrator } from '../nedbankFuneralCover';
import { nedbankApi } from '../../integrations/nedbank';

jest.mock('../../integrations/nedbank');

describe('NedbankFuneralCoverOrchestrator', () => {
  let orchestrator: NedbankFuneralCoverOrchestrator;

  beforeEach(() => {
    orchestrator = new NedbankFuneralCoverOrchestrator();
  });

  it('should load accounts', async () => {
    (nedbankApi.getAccounts as jest.Mock).mockResolvedValue({
      accounts: [{ accountId: '123', accountType: 'SAVINGS' }]
    });

    const result = await orchestrator.executeAction('loadAccounts', mockContext, {});

    expect(result.success).toBe(true);
    expect(result.data.accounts).toHaveLength(1);
    expect(result.metadata?.accounts).toBeDefined();
  });

  // More tests...
});
```

### Integration Tests

Test full orchestration flow end-to-end:

```typescript
// Test: Create app → Load accounts → Generate quote → Accept quote → Issue policy
```

## Security Considerations

1. **Authentication**: All orchestration endpoints require auth
2. **Authorization**: Users can only access their own applications
3. **Rate Limiting**: Orchestration endpoints are rate-limited
4. **API Key Security**: Store Nedbank API keys in environment variables
5. **Error Handling**: Never expose sensitive API details in errors

## Performance Considerations

1. **Debouncing**: Use appropriate debounce times for validation (500-800ms)
2. **Caching**: Cache reference data (max dependants, categories)
3. **Metadata Size**: Keep metadata under 10KB to avoid performance issues
4. **Async Actions**: Run non-blocking actions in background

## Troubleshooting

### Orchestrator not found

```
Error: Orchestrator 'my_product' not found
```

**Solution**: Ensure orchestrator is registered in `backend/src/orchestrators/index.ts`

### API metadata not persisting

**Check**:
1. Migration ran successfully (`api_metadata` column exists)
2. Orchestrator returns metadata in response
3. Frontend calls `executeAction` (not direct API calls)

### Nedbank API disabled warning

```
⚠️ Nedbank API is disabled, returning mock data
```

**Solution**: Set `NEDBANK_API_ENABLED=true` in environment

## Future Enhancements

1. **Retry Logic**: Add automatic retry for failed API calls
2. **Webhook Support**: Allow orchestrators to register webhooks
3. **Background Jobs**: Queue long-running actions
4. **Audit Logging**: Log all orchestration actions
5. **Metrics**: Track API call success rates and latencies

## Support

For questions or issues:
- Check the implementation examples in `backend/src/orchestrators/nedbankFuneralCover.ts`
- Review the plan in `api.plan.md`
- Contact the development team

---

**Last Updated**: November 12, 2025
**Framework Version**: 1.0.0

