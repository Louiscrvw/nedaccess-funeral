# Application Form Consolidation Plan

**Status**: Planning Phase  
**Priority**: Medium (Post-SQL Migration)  
**Estimated Effort**: 3-5 days  
**Risk Level**: High (Major refactoring)

## Executive Summary

Consolidate the agent and user application form views into a unified component system that provides identical form filling experience while maintaining role-specific features (agent client selection, user self-service).

## Current State Analysis

### Agent Application Wizard
**File**: `frontend/src/pages/AgentApplicationWizardPage.tsx` (3,104 lines)

**Architecture**:
- 3-step wizard: Client Selection → Product Selection → Form Filling
- Custom inline field rendering (not using FieldRenderer)
- Plain state management (`formData`, `setFormData`)
- Custom components:
  - `DependentDropdownFieldWrapper` (~100 lines)
  - `DropdownField` (~80 lines)
  - `RepeaterEditor` (~838 lines) - Complex table editing with inline cell editing
  - `AgentDocumentUpload` (~200 lines)
  - Numeric field handlers (~50 lines)
- Complex wizard state management (~1,700 lines)

**Features**:
- Client search and selection
- Product selection
- Form prefilling from client data
- Duplicate draft detection
- Premium calculation (funeral products)
- Policy generation (funeral products)
- Document upload with validation
- Repeater sections with inline table editing
- Auto-save drafts
- Submit with validation

### User Application Form
**File**: `frontend/src/pages/ApplicationFormPage.tsx` (958 lines)

**Architecture**:
- Direct form access (no wizard steps)
- Uses existing `FieldRenderer` component (472 lines)
- React Hook Form throughout
- Section-based navigation with stepper
- Form preview before submission

**Features**:
- Section navigation
- Form validation
- Document upload
- Draft saving
- Form preview modal
- Submit with validation

### Shared Components
**File**: `frontend/src/components/FieldRenderer.tsx` (472 lines)

**Capabilities**:
- Text, numeric, date, boolean, dropdown fields
- Signature fields
- Formatted fields (phone, currency, etc.)
- Dependent dropdowns
- Group fields
- OCR metadata display
- Conditional visibility and required logic
- Memoization for performance

**Missing from FieldRenderer**:
- Repeater section support
- Document upload handling
- Agent-specific features

## Problem Statement

1. **Code Duplication**: Two separate implementations with ~70% overlapping logic
2. **Maintenance Burden**: Changes must be made in two places
3. **Inconsistent Experience**: Agent and user forms look and behave differently
4. **Testing Complexity**: Must test two separate code paths
5. **Field Rendering**: Agent uses custom inline rendering, User uses FieldRenderer

## Consolidation Goals

1. **Single Form Engine**: One component handles all form rendering
2. **Identical Form Experience**: Agent and user see the same form UI
3. **Role-Specific Navigation**: Wizard for agents, direct access for users
4. **Shared Components**: RepeaterEditor, DocumentUpload, FieldRenderer work for both
5. **Maintainability**: Changes in one place benefit both flows
6. **Performance**: No performance degradation
7. **Backward Compatibility**: Existing forms continue to work during migration

## Proposed Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                 UnifiedApplicationFormPage                   │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐ │
│  │            Role Detection & Navigation Layer           │ │
│  │                                                        │ │
│  │  Agent Path:                    User Path:            │ │
│  │  1. Client Selector    →        Direct to Form       │ │
│  │  2. Product Selector   →                             │ │
│  │  3. Form Engine                 Form Engine          │ │
│  └────────────────────────────────────────────────────────┘ │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐ │
│  │                     Form Engine                        │ │
│  │                                                        │ │
│  │  - Section Management                                  │ │
│  │  - Validation Engine                                   │ │
│  │  - Auto-save Logic                                     │ │
│  │  - Submit Handler                                      │ │
│  │  - Premium Calculation                                 │ │
│  │  - Policy Generation                                   │ │
│  └────────────────────────────────────────────────────────┘ │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐ │
│  │                 Shared Components                      │ │
│  │                                                        │ │
│  │  - Enhanced FieldRenderer                              │ │
│  │  - RepeaterSection                                     │ │
│  │  - DocumentUpload                                      │ │
│  │  - SectionNav                                          │ │
│  │  - FormPreview                                         │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

## Implementation Plan

### Phase 1: Extract Shared Components (2 days)

#### 1.1: Create RepeaterSection Component
**File**: `frontend/src/components/forms/RepeaterSection.tsx` (~850 lines)

- Extract from `AgentApplicationWizardPage.tsx` lines 310-1147
- Make it work with react-hook-form
- Support both inline table editing and form-based editing
- Handle mobile vs desktop views
- Dependencies:
  - `handleNumericChange`, `handleNumericBlur` utils
  - `arraysEqual` helper
  - `DropdownField` component

**Interface**:
```typescript
interface RepeaterSectionProps {
  applicationId: string | number;
  sectionKey: string;
  itemLabel?: string;
  fields: FieldBase[];
  initialItems?: any[];
  formData: Record<string, any>;
  onDataChange?: (sectionKey: string, data: any[]) => void;
  maxItems?: number;
  control: any; // react-hook-form control
}
```

#### 1.2: Create DocumentUpload Component
**File**: `frontend/src/components/forms/DocumentUpload.tsx` (~250 lines)

- Extract from `AgentApplicationWizardPage.tsx` lines 1165-1362
- Support both agent and user contexts
- Handle upload, validation, preview
- Integrate with document API

**Interface**:
```typescript
interface DocumentUploadProps {
  applicationId: string | number;
  docDef: DocumentDefinition;
  formData: Record<string, any>;
  onUploadComplete?: (documentId: number) => void;
  mode?: 'agent' | 'user';
}
```

#### 1.3: Create Field Helper Utils
**File**: `frontend/src/lib/fieldHelpers.ts` (~100 lines)

- Extract numeric field handlers
- Extract validation helpers
- Make them reusable

```typescript
export function handleNumericChange(
  currentValue: any,
  field: any,
  onChange: (value: any) => void
): void;

export function handleNumericBlur(
  currentValue: any,
  field: any,
  onChange: (value: any) => void
): void;

export function arraysEqual(a: any[], b: any[]): boolean;
```

#### 1.4: Enhance FieldRenderer
**File**: `frontend/src/components/FieldRenderer.tsx` (update existing)

- Add support for repeater sections
- Ensure all field types from agent wizard are supported
- Add agent-specific field features if any
- Performance optimization with better memoization

### Phase 2: Create Form Engine (1 day)

#### 2.1: Create FormEngine Component
**File**: `frontend/src/components/forms/FormEngine.tsx` (~600 lines)

Core responsibilities:
- Form state management (react-hook-form)
- Section navigation logic
- Validation orchestration
- Auto-save implementation
- Submit handling
- Premium calculation integration
- Policy generation integration
- Document upload coordination

**Interface**:
```typescript
interface FormEngineProps {
  applicationId: string | number;
  formSchema: FormJson;
  initialAnswers?: Record<string, any>;
  initialSections?: Record<string, any>;
  mode: 'agent' | 'user';
  userRoles: string[];
  onSave?: () => void;
  onSubmit?: () => void;
  onCancel?: () => void;
}
```

**Features**:
- Section visibility evaluation
- Field visibility evaluation
- Conditional required fields
- Draft auto-save
- Validation before submit
- Preview modal integration
- Document upload tracking
- Repeater section data management

### Phase 3: Create Navigation Layer (1 day)

#### 3.1: Create Wizard Navigation
**File**: `frontend/src/components/forms/WizardNavigation.tsx` (~200 lines)

- Client selection step (agent only)
- Product selection step (agent only)
- Form step (both)
- Step validation
- Breadcrumb display

#### 3.2: Create Client Selector
**File**: `frontend/src/components/forms/ClientSelector.tsx` (~150 lines)

- Extract from agent wizard
- Client search
- Client prefill integration

#### 3.3: Create Product Selector  
**File**: `frontend/src/components/forms/ProductSelector.tsx` (~100 lines)

- Extract from agent wizard
- Product list with filtering
- Duplicate draft detection

### Phase 4: Create Unified Page (0.5 days)

#### 4.1: UnifiedApplicationFormPage
**File**: `frontend/src/pages/UnifiedApplicationFormPage.tsx` (~300 lines)

```typescript
export function UnifiedApplicationFormPage() {
  const user = useAuthStore((s) => s.user);
  const userRoles = user?.roles || [];
  const isAgent = userRoles.includes('agent');
  
  // Route params
  const { applicationId } = useParams();
  const [searchParams] = useSearchParams();
  
  // Agent-specific state
  const [selectedClient, setSelectedClient] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  
  // Determine mode and flow
  if (isAgent && !applicationId) {
    // New application - show wizard
    return (
      <WizardNavigation
        onClientSelect={setSelectedClient}
        onProductSelect={setSelectedProduct}
      >
        {selectedClient && selectedProduct && (
          <FormEngine
            mode="agent"
            applicationId={applicationId}
            formSchema={formSchema}
            userRoles={userRoles}
          />
        )}
      </WizardNavigation>
    );
  }
  
  // Edit mode or user mode - direct to form
  return (
    <FormEngine
      mode={isAgent ? 'agent' : 'user'}
      applicationId={applicationId}
      formSchema={formSchema}
      userRoles={userRoles}
    />
  );
}
```

### Phase 5: Migration & Testing (1 day)

#### 5.1: Update Routes
- Point agent route to `UnifiedApplicationFormPage`
- Point user route to `UnifiedApplicationFormPage`
- Keep old pages as fallback temporarily

#### 5.2: Feature Parity Testing
**Agent Flow**:
- [ ] Client selection works
- [ ] Product selection works
- [ ] Form prefilling works
- [ ] Premium calculation works
- [ ] Policy generation works
- [ ] Document upload works
- [ ] Repeater sections work
- [ ] Submit validation works
- [ ] Draft auto-save works

**User Flow**:
- [ ] Direct form access works
- [ ] Section navigation works
- [ ] Form validation works
- [ ] Document upload works
- [ ] Form preview works
- [ ] Submit works
- [ ] Draft save works

**Shared**:
- [ ] Conditional field visibility
- [ ] Conditional required fields
- [ ] Dependent dropdowns
- [ ] Numeric field validation
- [ ] Date field validation
- [ ] Signature fields
- [ ] Form schema validation

#### 5.3: Performance Testing
- [ ] Form renders in < 500ms
- [ ] Field changes are instant
- [ ] No unnecessary re-renders
- [ ] Section switching is smooth

#### 5.4: Cleanup
- Archive old `AgentApplicationWizardPage.tsx`
- Archive old `ApplicationFormPage.tsx`
- Remove duplicated code
- Update documentation

## Risk Mitigation

### High-Risk Areas

1. **Repeater Section Logic** (Risk: High)
   - Most complex component (~838 lines)
   - Inline table editing
   - Policy generation integration
   - Mitigation: Extract first, test extensively before integrating

2. **Premium Calculation** (Risk: Medium)
   - Product-specific logic
   - Agent-only feature
   - Mitigation: Keep as separate service, integrate via FormEngine

3. **State Management** (Risk: Medium)
   - Agent uses plain state, User uses react-hook-form
   - Mitigation: Standardize on react-hook-form for both

4. **Backward Compatibility** (Risk: Medium)
   - Existing forms must continue working
   - Mitigation: Feature flag to enable new unified form, rollback option

### Testing Strategy

1. **Unit Tests**
   - Each extracted component
   - Field helpers
   - Validation logic

2. **Integration Tests**
   - Agent wizard flow end-to-end
   - User form flow end-to-end
   - Document upload
   - Submit and validation

3. **Manual Testing**
   - Full agent flow on staging
   - Full user flow on staging
   - Edge cases (validation errors, network failures)

4. **Performance Testing**
   - Load time
   - Field change responsiveness
   - Memory usage

## Rollout Plan

### Phase 1: Feature Branch
- Develop on `feature/unified-application-form` branch
- Regular merges from main
- No production impact

### Phase 2: Staging Deployment
- Deploy to staging
- Internal testing by team
- Fix issues found

### Phase 3: Canary Release
- Enable unified form for 10% of users via feature flag
- Monitor for errors
- Gradually increase to 50%, then 100%

### Phase 4: Full Release
- Remove feature flag
- Archive old code
- Update documentation

### Phase 5: Cleanup
- Remove old components
- Simplify code structure
- Update training materials

## Success Metrics

1. **Code Reduction**: Reduce total form code by >30%
2. **Maintenance Time**: Reduce time to implement form changes by >50%
3. **Bug Rate**: No increase in form-related bugs
4. **Performance**: No degradation in form load time
5. **User Experience**: Identical form experience for agent and user

## Dependencies

### External Dependencies
- React Hook Form (already installed)
- Material-UI (already installed)
- TanStack Query (already installed)

### Internal Dependencies
- `FieldRenderer` component
- `DependentDropdownField` component
- `SignatureField` component
- `FormattedTextField` component
- Form validation utilities
- Form condition evaluation

### API Dependencies
- `ApplicationsApi.patchAnswers`
- `ApplicationsApi.updateSection`
- `DocumentsApi.register`
- `UploadsApi.uploadLocal`
- `AgentApi.getForm`
- `FormsApi.byApplication`

## Timeline

```
Week 1:
- Day 1-2: Extract RepeaterSection, DocumentUpload components
- Day 3: Create field helpers, enhance FieldRenderer
- Day 4: Create FormEngine core
- Day 5: Create FormEngine integrations

Week 2:
- Day 1: Create navigation components (Wizard, Client, Product)
- Day 2: Create UnifiedApplicationFormPage
- Day 3: Integration testing
- Day 4: Bug fixes and refinements
- Day 5: Staging deployment and testing
```

## Post-Consolidation Benefits

1. **Maintainability**
   - Single codebase for all form logic
   - Changes benefit both agent and user
   - Easier to add new field types

2. **Consistency**
   - Identical form experience
   - Same validation rules
   - Same error messages

3. **Performance**
   - Shared component memoization
   - Reduced bundle size
   - Better code splitting

4. **Testing**
   - Single test suite
   - Easier to maintain tests
   - Better coverage

5. **Developer Experience**
   - Easier onboarding
   - Clear component boundaries
   - Better documentation

## Open Questions

1. Should we keep the wizard for agents or make it optional?
2. Should we support keyboard navigation in repeater tables?
3. Should we add undo/redo for repeater section edits?
4. Should we support bulk import for repeater sections?
5. Should we add form field analytics (time spent, errors)?

## Related Documents

- [SQL Migration Status Report](../MIGRATION_STATUS_REPORT.md)
- [Frontend Integration Checklist](../frontend/.cursor/rules/50-frontend-integration-checklist.mdc)
- [Form Schema Validation](../backend/src/validation/formSchema.ts)
- [Form Conditions Library](../frontend/src/lib/formConditions.ts)

## Approval Required From

- [ ] Product Owner - Feature parity confirmation
- [ ] Tech Lead - Architecture review
- [ ] QA Lead - Testing strategy approval
- [ ] DevOps - Deployment plan approval

---

**Document Version**: 1.0  
**Last Updated**: 2026-01-13  
**Next Review**: After SQL migration testing complete
