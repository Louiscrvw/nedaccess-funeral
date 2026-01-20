# Field Types Compatibility Matrix

## Audit Date: 2026-01-19
## Purpose: Phase 1.1 - Document all field types before creating EnhancedFieldRenderer

---

## Field Types Found

### Agent Application Wizard Page (Source of Truth)
**File**: `frontend/src/pages/AgentApplicationWizardPage.tsx`  
**Lines**: 3040-3160 (field rendering)  
**State Management**: Plain `useState` (formData object)

| Field Type | Lines | Features | Validation | Notes |
|------------|-------|----------|------------|-------|
| **text** | 3040-3052 | - Full width<br>- Required support<br>- Readonly support<br>- Disabled background for readonly | Required attribute | Basic text input |
| **numeric** | 3054-3074 | - Type="text" (not number)<br>- **Currency prefix "N$"** (InputAdornment)<br>- Min/max validation **on blur**<br>- Readonly support<br>- inputMode: 'decimal'<br>- pattern: '[0-9]*' | - handleNumericChange (no validation)<br>- handleNumericBlur (applies min/max) | **CRITICAL**: Min/max only enforced on blur |
| **date** | 3076-3091 | - Type="date"<br>- Required support<br>- Readonly support<br>- Shrink label | Required attribute | Standard date picker |
| **boolean** | 3093-3104 | - Switch control<br>- FormControlLabel<br>- Readonly support | N/A | Toggle switch |
| **info** | 3106-3114 | - Alert severity="info"<br>- Bold label<br>- Content field | N/A | Display-only information |
| **dropdown** | 3116-3132 | - **Dependent dropdown** support<br>- Regular dropdown fallback<br>- Uses DropdownField component | Required in field def | Can depend on other fields |
| **alphanumeric** | 3134-3147 | - Pattern: '[a-zA-Z0-9]*'<br>- Required support<br>- Readonly support | Pattern validation | Letters and numbers only |
| **signature** | 3149-3156 | - SignatureField component<br>- Required support<br>- Readonly support | Required attribute | Digital signature capture |

**Special Sections**:
- **Repeater Sections** (lines 2983-3019): Dynamic arrays of sub-forms with add/edit/delete UI
- Uses `RepeaterEditor` component
- Stored in `sectionDataMap` (separate from formData)

---

### Current FieldRenderer (User-Side)
**File**: `frontend/src/components/FieldRenderer.tsx`  
**State Management**: react-hook-form (Controller)

| Field Type | Lines | Features | Validation | Differences from Agent |
|------------|-------|----------|------------|----------------------|
| **text** | 300-356 | - FormattedTextField support<br>- OCR metadata badges<br>- FieldWrapper with prefill indicator | react-hook-form rules | **✅ Has formatting**<br>**✅ Has OCR support**<br>**❌ No currency prefix** |
| **numeric** | 228-298 | - handleNumericChange<br>- handleNumericBlur<br>- Min/max validation<br>- inputMode: 'decimal' | - Min/max on blur<br>- Prevents negative | **✅ Similar logic**<br>**❌ No currency prefix**<br>**❌ Different validation** |
| **date** | 226 | - Type='date'<br>- inputType logic | react-hook-form rules | **✅ Compatible** |
| **boolean** | 146-183 | - Switch with FormControlLabel<br>- OCR badge support<br>- Aria labels | N/A | **✅ Compatible**<br>**✅ Better accessibility** |
| **dropdown** | 186-221 | - optionsCategory<br>- **Dependent dropdown** (DependentDropdownField)<br>- DropdownField component | react-hook-form rules | **✅ Has dependent support**<br>**✅ Uses same lookup API** |
| **signature** | 114-144 | - SignaturePad component<br>- OCR metadata<br>- Width/height props | react-hook-form rules | **✅ Compatible**<br>**✅ Better accessibility** |
| **group** | 99-112 | - Nested field rendering<br>- Recursive FieldRenderer calls | N/A | **❌ Agent doesn't have this**<br>(May not be needed) |

**Missing in FieldRenderer**:
- ❌ **info** field type (Alert display)
- ❌ **alphanumeric** field type
- ❌ **Currency prefix "N$"** for numeric fields
- ❌ **Repeater sections** (Agent has RepeaterEditor)

**Additional Features in FieldRenderer**:
- ✅ OCR metadata badges (pre-filled field indicators)
- ✅ FormattedTextField component
- ✅ Better accessibility (aria-labels)
- ✅ FieldWrapper component for consistent styling

---

## Gap Analysis

### Critical Gaps (Must implement in EnhancedFieldRenderer)

1. **Currency Prefix for Numeric Fields** ⚠️ HIGH PRIORITY
   - Agent uses `InputAdornment` with "N$" prefix
   - FieldRenderer does not support this
   - **Solution**: Add `format="currency"` support with N$ prefix

2. **Info Field Type** ⚠️ MEDIUM PRIORITY
   - Agent renders info fields as Alert components
   - FieldRenderer doesn't support this type
   - **Solution**: Add info field rendering

3. **Alphanumeric Field Type** ⚠️ MEDIUM PRIORITY
   - Agent has alphanumeric with pattern validation
   - FieldRenderer treats as text
   - **Solution**: Add alphanumeric type with pattern

4. **Repeater Section Rendering** ⚠️ HIGH PRIORITY
   - Agent uses RepeaterEditor component
   - FieldRenderer doesn't handle repeaters
   - **Solution**: Keep RepeaterEditor separate OR integrate

5. **Min/Max Validation Timing** ⚠️ HIGH PRIORITY
   - Agent validates on blur (correct behavior)
   - FieldRenderer validates on blur (compatible)
   - **Solution**: Ensure consistent behavior

### Nice-to-Have Features (From FieldRenderer)

1. **OCR Metadata Badges** ✨
   - Shows which fields were pre-filled
   - Better UX feedback
   - **Keep in EnhancedFieldRenderer**

2. **FormattedTextField** ✨
   - Handles various formats (phone, email, etc.)
   - **Keep in EnhancedFieldRenderer**

3. **Better Accessibility** ✨
   - Aria labels
   - Better screen reader support
   - **Keep in EnhancedFieldRenderer**

---

## State Management Compatibility

### Agent Wizard (Plain State)
```typescript
const [formData, setFormData] = useState<Record<string, any>>({});
const handleFieldChange = (path: string, value: any) => {
  setFormData(prev => ({ ...prev, [path]: value }));
};
```

### User Form (react-hook-form)
```typescript
const methods = useForm<Record<string, any>>();
<Controller
  name={path}
  control={control}
  render={({ field: rhf }) => (
    <TextField value={rhf.value} onChange={rhf.onChange} />
  )}
/>
```

### Adapter Strategy
EnhancedFieldRenderer must support BOTH approaches via a `mode` prop:
- `mode="form"` - Works with plain state (formData + onChange callback)
- `mode="hookForm"` - Works with react-hook-form Controller

---

## EnhancedFieldRenderer Interface (Proposed)

```typescript
interface EnhancedFieldRendererProps {
  // Field definition (from JSON schema)
  field: FieldBase;
  fieldPath: string;
  
  // State management (plain or hook-form)
  mode: 'form' | 'hookForm';
  
  // Plain state props (used when mode="form")
  value?: any;
  onChange?: (path: string, value: any) => void;
  onBlur?: (path: string) => void;
  error?: string;
  formData?: Record<string, any>; // For conditional logic
  
  // react-hook-form props (used when mode="hookForm")
  control?: Control<any>;
  pathPrefix?: string;
  onPatch?: (path: string, value: any) => void;
  
  // Common props
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  ocrMetadata?: OcrMetadata;
  userRoles?: string[];
}
```

---

## Implementation Priority

### Phase 1.2 Tasks (in order):

1. **Create EnhancedFieldRenderer.tsx** ✅
   - Support both state management modes
   - Implement all field types from Agent
   - Add OCR metadata support from FieldRenderer
   - Add accessibility improvements

2. **Field Types to Implement** (in order):
   - ✅ text (with formatting)
   - ✅ numeric (with N$ currency prefix, min/max on blur)
   - ✅ date
   - ✅ boolean (switch)
   - ✅ dropdown (with dependent support)
   - ✅ alphanumeric
   - ✅ signature
   - ✅ info (alert display)

3. **Components to Reuse**:
   - ✅ SignaturePad (from FieldRenderer)
   - ✅ FormattedTextField (from FieldRenderer)
   - ✅ DependentDropdownField (from FieldRenderer)
   - ✅ FieldWrapper (from FieldRenderer)
   - ✅ PreFilledFieldBadge (from FieldRenderer)

4. **Repeater Sections**:
   - ⚠️ Keep RepeaterEditor as separate component
   - EnhancedFieldRenderer will NOT handle repeaters directly
   - Repeater sections call EnhancedFieldRenderer for each field

---

## Testing Matrix

| Field Type | Test Case | Expected Behavior |
|------------|-----------|-------------------|
| text | Basic input | Value updates on change |
| text | Readonly | Disabled background, no edits |
| numeric | Currency format | "N$" prefix shows |
| numeric | Min validation | Value clamped to min on blur |
| numeric | Max validation | Value clamped to max on blur |
| numeric | Typing | No validation during typing |
| date | Date picker | Native date picker works |
| boolean | Toggle | Switch updates formData |
| dropdown | Select option | Value updates |
| dropdown | Dependent | Options load based on parent |
| alphanumeric | Invalid chars | Pattern prevents non-alphanumeric |
| signature | Draw | Signature captures as base64 |
| info | Display | Alert shows, no input |

---

## Success Criteria

✅ EnhancedFieldRenderer handles ALL field types from Agent  
✅ Zero visual differences from Agent rendering  
✅ Works with both plain state AND react-hook-form  
✅ Currency prefix "N$" renders correctly  
✅ Min/max validation on blur (not on change)  
✅ Dependent dropdowns work  
✅ Info fields display as alerts  
✅ Alphanumeric pattern validation  
✅ OCR metadata badges (bonus)  
✅ Accessibility improvements (bonus)  

---

## Files to Reference

**Agent Wizard**:
- `frontend/src/pages/AgentApplicationWizardPage.tsx` (lines 3040-3160)
- `frontend/src/pages/AgentApplicationWizardPage.tsx` (lines 1380-1450) - handleNumericChange/Blur

**Current FieldRenderer**:
- `frontend/src/components/FieldRenderer.tsx`
- `frontend/src/components/FormattedTextField.tsx`
- `frontend/src/components/DependentDropdownField.tsx`
- `frontend/src/components/SignaturePad.tsx`
- `frontend/src/components/PreFilledFieldBadge.tsx`

**Utilities**:
- `frontend/src/lib/formConditions.ts` - Field visibility logic
- `frontend/src/lib/formValidation.ts` - Validation logic
- `frontend/src/types/form.ts` - Type definitions

---

## Next Steps

1. ✅ Audit complete - this document
2. ⏭️ **Phase 1.2**: Create EnhancedFieldRenderer.tsx
3. ⏭️ **Phase 1.3**: Write comprehensive tests
4. ⏭️ **Phase 2.1**: Create adapter for plain state
5. ⏭️ **Phase 2.2**: Migrate Agent page to use it
