# AWS Integration Testing Checklist

This document provides a comprehensive testing checklist for the AWS services integration including Amplify Liveness, OCR Auto-fill, Notifications, and Health Monitoring.

---

## Prerequisites

- [ ] Backend is running with AWS credentials configured
- [ ] Frontend is running (`yarn dev`)
- [ ] Test user account is registered and logged in
- [ ] Browser console is open for debugging
- [ ] Network tab is open to monitor API calls

---

## 1. Liveness Check Flow

### Happy Path
- [ ] Navigate to KYC page (`/kyc`)
- [ ] Start liveness check
- [ ] Verify session initialization shows loading state
- [ ] Verify AWS Amplify FaceLivenessDetector component loads
- [ ] Complete liveness check successfully
- [ ] Verify "Verification Successful" message appears
- [ ] Verify results are polled from backend
- [ ] Verify KYC session is marked as PASSED
- [ ] Verify no console errors

### Error Scenarios
- [ ] Test with poor lighting - verify helpful error message
- [ ] Test with face partially covered - verify detection fails gracefully
- [ ] Test cancellation - verify cleanup happens correctly
- [ ] Test session timeout - verify appropriate error message
- [ ] Test retry after failure - verify new session is created
- [ ] Verify error messages are user-friendly (no technical jargon)

### Mobile Testing
- [ ] Test on mobile device (or responsive mode)
- [ ] Verify camera permissions are requested correctly
- [ ] Verify liveness UI is responsive and usable
- [ ] Verify touch interactions work correctly

---

## 2. OCR Auto-Fill

### Bank Statement
- [ ] Upload a bank statement document
- [ ] Verify upload success notification
- [ ] Verify OCR polling starts automatically
- [ ] Verify "Analyzing document..." status shows
- [ ] Wait for OCR completion (~10-30 seconds)
- [ ] Verify "Document Analyzed" notification appears
- [ ] Verify OCR Suggestions Panel appears
- [ ] Verify extracted fields:
  - Account holder name
  - Account number
  - Bank name
  - Branch code (if available)
- [ ] Verify confidence scores display correctly
- [ ] Verify "Apply" button for individual fields
- [ ] Click "Apply" on one field - verify it fills the form
- [ ] Verify field is removed from suggestions after applying
- [ ] Click "Apply All" - verify all remaining fields are filled
- [ ] Verify suggestions panel disappears after applying all
- [ ] Verify form values persist correctly

### Payslip
- [ ] Upload a payslip document
- [ ] Wait for OCR completion
- [ ] Verify OCR Suggestions Panel appears
- [ ] Verify extracted fields:
  - Employee name
  - Gross salary (formatted as number)
  - Net salary
  - Employer name
  - Position
  - Employee ID
- [ ] Verify salary values are properly transformed (no currency symbols)
- [ ] Test applying individual suggestions
- [ ] Test "Apply All" functionality
- [ ] Test "Dismiss All" functionality

### Address Proof
- [ ] Upload address proof (utility bill, etc.)
- [ ] Wait for OCR completion
- [ ] Verify OCR Suggestions Panel appears
- [ ] Verify extracted fields:
  - Full address
  - Street address
  - City
  - Postal code
  - Province/State
- [ ] Test applying suggestions
- [ ] Verify address fields are properly formatted

### Employment Letter
- [ ] Upload employment letter
- [ ] Wait for OCR completion
- [ ] Verify extracted fields:
  - Company name
  - Employee name
  - Position
  - Start date (formatted as YYYY-MM-DD)
  - Salary
- [ ] Test date transformation works correctly
- [ ] Test applying suggestions

### OCR Error Scenarios
- [ ] Upload invalid/corrupted document - verify error handling
- [ ] Upload very large file - verify timeout handling
- [ ] Test OCR timeout (>60 seconds) - verify background message
- [ ] Test OCR failure - verify retry button appears
- [ ] Click retry - verify new OCR process starts
- [ ] Test uploading same document twice - verify each gets unique OCR

### Current Values Handling
- [ ] Manually fill a form field
- [ ] Upload document with OCR data for that field
- [ ] Verify suggestion shows both current and suggested value
- [ ] Verify current value is shown with strikethrough if different
- [ ] Verify applying suggestion overwrites current value

---

## 3. Notification System

### Notification Types
- [ ] **Success**: Complete a KYC step - verify green success toast
- [ ] **Error**: Fail liveness check - verify red error toast with retry action
- [ ] **Warning**: Upload oversized file - verify yellow warning toast
- [ ] **Info**: OCR completion - verify blue info toast

### Notification Behavior
- [ ] Verify notifications appear top-right (desktop)
- [ ] Verify notifications appear top-center (mobile)
- [ ] Verify slide-in animation is smooth
- [ ] Verify auto-dismiss after 5 seconds (info/success)
- [ ] Verify error notifications don't auto-dismiss
- [ ] Verify close button works
- [ ] Verify max 3 notifications visible at once
- [ ] Trigger 5+ notifications quickly - verify only 3 show, others queue

### Notification Actions
- [ ] Trigger error with retry action - verify button appears
- [ ] Click retry action - verify action executes
- [ ] Verify notification closes after action click
- [ ] Test multiple actions in one notification (if applicable)

---

## 4. AWS Health Monitoring

### Healthy State
- [ ] Verify no health banner shows when all services are healthy
- [ ] Check `/healthz/aws` endpoint returns status: "ok"

### Degraded State (Simulated)
- [ ] Simulate degraded service (backend config or mock)
- [ ] Verify warning banner appears at top of page
- [ ] Verify banner shows affected service names
- [ ] Click expand button - verify service details show
- [ ] Verify each service shows status chip (OK/ERROR)
- [ ] Verify last checked timestamp displays
- [ ] Verify banner persists across page navigations

### Health Banner Behavior
- [ ] Verify banner auto-hides when services restored
- [ ] Verify health check runs every 60 seconds
- [ ] Verify health check pauses when page hidden
- [ ] Verify health check resumes when page visible
- [ ] Test with multiple degraded services
- [ ] Verify service names are user-friendly (not technical codes)

---

## 5. Error Handling

### AWS Service Errors
- [ ] **503 Service Unavailable**: Verify retry message
- [ ] **429 Rate Limited**: Verify "wait" message
- [ ] **OCR Timeout**: Verify background processing message
- [ ] **Liveness Failed**: Verify helpful tips message
- [ ] **S3 Upload Error**: Verify file storage error message

### Error Messages Quality
- [ ] Verify no technical error codes shown to users
- [ ] Verify all error messages have clear next steps
- [ ] Verify retryable errors show retry button
- [ ] Verify non-retryable errors explain what to do
- [ ] Verify errors are logged to console for debugging

### Retry Logic
- [ ] Test retry button on OCR failure - verify new process starts
- [ ] Test retry on liveness failure - verify new session created
- [ ] Test exponential backoff (if visible in logs)
- [ ] Verify max retry attempts are respected

---

## 6. Mobile Responsiveness

### Viewport Sizes
- [ ] Test at 360px width (mobile)
- [ ] Test at 768px width (tablet)
- [ ] Test at 1024px width (desktop)
- [ ] Test at 1920px width (large desktop)

### Components
- [ ] **Liveness**: Camera UI fits screen
- [ ] **OCR Suggestions**: Stacks properly on mobile
- [ ] **Notifications**: Positioned correctly on all sizes
- [ ] **Health Banner**: Readable and expandable on mobile
- [ ] **Forms**: Input fields don't overflow
- [ ] **Buttons**: Touch-friendly size (min 44x44px)

### Interactions
- [ ] Test touch gestures (tap, swipe if applicable)
- [ ] Verify no horizontal scroll on any page
- [ ] Verify text remains readable (min 14px)
- [ ] Test landscape orientation on mobile

---

## 7. Integration Points

### User Application Flow
- [ ] Register new user
- [ ] Complete KYC with Amplify liveness
- [ ] Start new application
- [ ] Upload documents with OCR
- [ ] Review OCR suggestions
- [ ] Apply suggestions to form
- [ ] Submit application
- [ ] Verify all data saved correctly

### Agent Application Flow
- [ ] Login as agent
- [ ] Create new client application
- [ ] Upload documents (as agent)
- [ ] Verify OCR auto-fill works in agent view
- [ ] Apply OCR suggestions
- [ ] Submit application on behalf of client
- [ ] Verify all data saved correctly

### Admin View
- [ ] Login as admin
- [ ] View submitted applications
- [ ] Verify OCR results visible in application details
- [ ] Verify liveness results visible
- [ ] Verify confidence scores shown
- [ ] Test document download
- [ ] Verify AWS health status accessible

---

## 8. Performance

### Load Times
- [ ] Liveness session initialization <3 seconds
- [ ] OCR processing <30 seconds for typical document
- [ ] Notification appearance <100ms
- [ ] Health check <500ms
- [ ] Page load with health check <2 seconds

### Resource Usage
- [ ] Monitor memory usage during liveness check
- [ ] Verify no memory leaks after multiple operations
- [ ] Verify camera stream is properly released
- [ ] Verify polling stops after completion
- [ ] Check network tab for efficient API calls

---

## 9. Browser Compatibility

- [ ] Chrome (latest)
- [ ] Firefox (latest)
- [ ] Safari (latest)
- [ ] Edge (latest)
- [ ] Mobile Safari (iOS)
- [ ] Chrome Mobile (Android)

### Known Issues
- Document any browser-specific issues here
- Note any features that don't work in certain browsers

---

## 10. Accessibility

- [ ] Keyboard navigation works for all interactive elements
- [ ] Screen reader announces notifications
- [ ] Form labels are properly associated
- [ ] Color contrast meets WCAG AA standards
- [ ] Focus indicators are visible
- [ ] Error messages are announced to screen readers

---

## Testing Sign-Off

| Component | Tested By | Date | Status | Notes |
|-----------|-----------|------|--------|-------|
| Liveness | | | ⬜ | |
| OCR Auto-fill (Bank) | | | ⬜ | |
| OCR Auto-fill (Payslip) | | | ⬜ | |
| OCR Auto-fill (Address) | | | ⬜ | |
| Notifications | | | ⬜ | |
| Health Monitoring | | | ⬜ | |
| Error Handling | | | ⬜ | |
| Mobile Responsive | | | ⬜ | |
| Performance | | | ⬜ | |
| Accessibility | | | ⬜ | |

**Status Legend:**
- ⬜ Not Started
- 🔄 In Progress
- ✅ Passed
- ❌ Failed
- ⚠️ Passed with Issues

---

## Bug Report Template

When reporting bugs found during testing:

```markdown
**Component**: [Liveness/OCR/Notification/Health]
**Severity**: [Critical/High/Medium/Low]
**Browser**: [Chrome 120, Firefox 121, etc.]
**Device**: [Desktop/Mobile, OS]

**Steps to Reproduce**:
1. ...
2. ...
3. ...

**Expected Behavior**:
...

**Actual Behavior**:
...

**Screenshots/Logs**:
[Attach console logs, screenshots]

**Workaround** (if any):
...
```

---

## Notes

- Update this checklist as new features are added
- Mark items as you complete them during testing
- Document any issues found in the Bug Report section
- Retest after bug fixes are deployed

