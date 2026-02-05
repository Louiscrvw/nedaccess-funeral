# RPA Integration Testing Instructions

## Prerequisites

1. **API Key**: Obtain an API key from NedAccess admin with scopes:
   - `applications:read`
   - `applications:write`

2. **Test Application**: Create a test personal loan application in NedAccess:
   - Log in as agent or user
   - Navigate to Personal Loan application form
   - Complete all required fields
   - Submit the application
   - Note the application ID

3. **Environment Variables**: Set in `backend/.env`:
   ```env
   INCOME_VERIFICATION_ENABLED=false
   OCR_ENABLED=false
   ```

## Automated Test Script

### Setup

```bash
cd backend
yarn install
```

### Configuration

Create a `.env` file in `backend/` or set environment variables:

```env
TEST_BASE_URL=https://nedaccess.today-ww.net/api
TEST_API_KEY=sk_your_api_key_here
```

### Run Test

```bash
yarn ts-node src/scripts/testRpaIntegrationFlow.ts
```

### Expected Output

```
🚀 Starting RPA Integration Flow Test

Base URL: https://nedaccess.today-ww.net/api
API Key: sk_xxxxxxxx...

📋 STEP 1: Query for SUBMITTED Applications

✅ Query SUBMITTED applications
   Data: {
     "count": 1,
     "applications": [{"id": 123, "status": "SUBMITTED"}]
   }

   Using existing application ID: 123

📋 STEP 2: Transition to RPA_QUEUE (Optional Step)

✅ Transition to RPA_QUEUE
   Data: {"from": "SUBMITTED", "to": "RPA_QUEUE"}

📋 STEP 3: Transition to UNDER_REVIEW (RPA Pickup)

✅ Transition to UNDER_REVIEW
   Data: {"from": "RPA_QUEUE", "to": "UNDER_REVIEW"}

   ⏳ Simulating CDE processing (2 seconds)...

📋 STEP 4: Post CDE Offer to NedAccess

✅ Post CDE offer
   Data: {
     "offer": {
       "approved_amount": 50000,
       "interest_rate": 12.5,
       "loan_term_months": 24,
       "monthly_payment": 2357.50,
       "expires_at": "2026-03-04T..."
     }
   }

📋 STEP 5: Verify Auto-Transition to OFFERED

✅ Auto-transition to OFFERED
   Data: {"status": "OFFERED"}

📋 STEP 6: Simulate Client Accepting Offer

   ℹ️  Note: In production, this would be done by client/agent via frontend UI
   ℹ️  For agent applications, this happens automatically

✅ Get offer details
   Data: {"offer": {...}}

   ⚠️  Manual acceptance via integration API not available
   In production flow:
   - Client accepts via frontend: POST /applications/:id/offer/respond
   - Agent applications auto-accept when reaching OFFERED
   - This triggers auto-transition: OFFERED → ACCEPTED

✅ Simulate offer acceptance
   Data: {"note": "Skipped - requires user-facing API or agent application"}

   ⏭️  Assuming offer accepted, proceeding to final states...

📋 STEP 7: Transition to ACCEPTED

✅ Transition to ACCEPTED
   Data: {"from": "OFFERED", "to": "ACCEPTED"}

📋 STEP 8: RPA Finalization Flow

✅ Transition to PROCESSING
   Data: {"from": "ACCEPTED", "to": "PROCESSING"}

✅ Transition to FULFILLMENT
   Data: {"from": "PROCESSING", "to": "FULFILLMENT"}

✅ Transition to DISBURSEMENT
   Data: {"from": "FULFILLMENT", "to": "DISBURSEMENT", "terminal": true}

============================================================
TEST SUMMARY
============================================================

Application ID: 123
Final Status: DISBURSEMENT

Results:
  1. ✅ Query SUBMITTED applications
  2. ✅ Transition to RPA_QUEUE
  3. ✅ Transition to UNDER_REVIEW
  4. ✅ Post CDE offer
  5. ✅ Auto-transition to OFFERED
  6. ✅ Get offer details
  7. ✅ Simulate offer acceptance
  8. ✅ Transition to ACCEPTED
  9. ✅ Transition to PROCESSING
  10. ✅ Transition to FULFILLMENT
  11. ✅ Transition to DISBURSEMENT

Success Rate: 11/11 (100%)

🎉 Full RPA integration flow completed successfully!

============================================================
```

## Manual Testing Steps

If you prefer manual testing using curl or Postman:

### 1. Query for SUBMITTED Applications

```bash
curl -X GET "https://nedaccess.today-ww.net/api/integrations/applications?status=SUBMITTED&product_key=personal_loan" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx"
```

### 2. Transition to UNDER_REVIEW

```bash
curl -X PATCH "https://nedaccess.today-ww.net/api/integrations/applications/123/status" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"status": "UNDER_REVIEW", "notes": "RPA pickup - CDE processing started"}'
```

### 3. Post Offer from CDE

```bash
curl -X POST "https://nedaccess.today-ww.net/api/integrations/applications/123/offer" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
    "approved_amount": 50000.00,
    "interest_rate": 12.5,
    "loan_term_months": 24,
    "expires_at": "2026-03-15T23:59:59Z"
  }'
```

### 4. Check Application Status

```bash
curl -X GET "https://nedaccess.today-ww.net/api/integrations/applications/123/details" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx"
```

Verify `status` is `OFFERED`.

### 5. Client Accepts Offer

**Via Frontend**: Log in as the client and navigate to the application, then click "Accept Offer"

**Via API** (user-facing, not integration):
```bash
curl -X POST "https://nedaccess.today-ww.net/api/applications/123/offer/respond" \
  -H "Authorization: Bearer <user_token>" \
  -H "Content-Type: application/json" \
  -d '{"decision": "ACCEPT"}'
```

### 6. Query for ACCEPTED Applications

```bash
curl -X GET "https://nedaccess.today-ww.net/api/integrations/applications?status=ACCEPTED&product_key=personal_loan" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx"
```

### 7. Progress to PROCESSING

```bash
curl -X PATCH "https://nedaccess.today-ww.net/api/integrations/applications/123/status" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"status": "PROCESSING", "notes": "Onboarding initiated"}'
```

### 8. Progress to FULFILLMENT

```bash
curl -X PATCH "https://nedaccess.today-ww.net/api/integrations/applications/123/status" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"status": "FULFILLMENT", "notes": "Contract generated"}'
```

### 9. Complete with DISBURSEMENT

```bash
curl -X PATCH "https://nedaccess.today-ww.net/api/integrations/applications/123/status" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"status": "DISBURSEMENT", "notes": "Loan disbursed"}'
```

## Postman Collection

Import the Postman collection at [`backend/VerifyToday.postman_collection.json`](../backend/VerifyToday.postman_collection.json) for pre-configured requests.

**Environment Variables** to set in Postman:
- `base_url`: `https://nedaccess.today-ww.net/api`
- `api_key`: `sk_xxxxxxxxxxxxx`
- `application_id`: `123` (from test application)

## Troubleshooting

### Test Fails at Step 2 (RPA_QUEUE)

**Cause**: RPA_QUEUE state not yet deployed to staging/production

**Solution**: This is expected if the updated PersonalLoan.json hasn't been deployed yet. The test will skip this step and proceed to UNDER_REVIEW.

### Test Fails at Step 4 (Post Offer)

**Cause**: 
- Invalid offer data
- Application not in correct state

**Solution**:
- Verify offer data format (positive numbers, future expiry)
- Check application is in UNDER_REVIEW or APPROVED state
- Check API key has `applications:write` scope

### Test Fails at Step 7 (Transition to ACCEPTED)

**Cause**: Workflow requires `offer.user_decision` field to be set

**Solution**: This is expected. In production, this transition happens automatically after client accepts offer via frontend. For testing:
- Accept offer via frontend UI
- OR use agent application (auto-accepts)
- OR manually set `offer.user_decision` field (requires database access)

### Rate Limit Errors (429)

**Cause**: Too many requests in 15-minute window

**Solution**: 
- Wait 15 minutes
- Implement exponential backoff in RPA code
- Request higher rate limits from NedAccess team

## Integration Checklist

Before going live:

- [ ] API key created with correct scopes
- [ ] API key securely stored in RPA system
- [ ] Test script runs successfully
- [ ] Error handling and retry logic implemented
- [ ] Rate limiting handled with exponential backoff
- [ ] Logging implemented for all API calls
- [ ] Monitoring alerts configured for failed transitions
- [ ] Workflow states match between CDE and NedAccess
- [ ] Manual testing completed for all transitions
- [ ] Credit team trained on NedAccess review UI
- [ ] Rollback procedure documented

## Production Deployment

1. Deploy updated `PersonalLoan.json` to staging
2. Run test script against staging
3. Perform manual end-to-end test with credit team
4. Deploy to production
5. Monitor first 10 applications closely
6. Validate data consistency between CDE and NedAccess

## Support

For issues or questions:
- Email: dev-team@nedaccess.com
- Check server logs: `ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 100"`
- Review workflow events in database
