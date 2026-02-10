# Deployment Guide: User Portal + AWS Face Liveness

This guide covers deploying the user self-service portal with AWS Rekognition Face Liveness integration.

## Overview

The implementation includes:
1. **Master Feature Flag** - `enable_user_portal` controls access to all user self-service features
2. **AWS Face Liveness** - Integrated into KYC verification flow
3. **Backend API** - Feature flags endpoint + existing liveness endpoints
4. **Frontend** - UserPortalGuard component + liveness integration

## Pre-Deployment Checklist

### Backend
- ✅ Feature flag service created (`backend/src/services/featureFlags.ts`)
- ✅ Feature flags API route created (`backend/src/routes/featureFlags.ts`)
- ✅ AWS config query methods added (`backend/src/queries/awsConfig.ts`)
- ✅ Route registered in `backend/src/routes/index.ts`
- ✅ SQL script for feature flag ready (`backend/sql/insert_user_portal_feature_flag.sql`)

### Frontend
- ✅ Feature flags hook created (`frontend/src/hooks/useFeatureFlags.ts`)
- ✅ UserPortalGuard component created (`frontend/src/components/UserPortalGuard.tsx`)
- ✅ Router updated with UserPortalGuard (`frontend/src/app/router.tsx`)
- ✅ Liveness integrated into KycFlow (`frontend/src/components/kyc/KycFlow.tsx`)
- ✅ FeatureFlagsApi added (`frontend/src/lib/api.ts`)

### AWS Configuration
- ⚠️ **MANUAL STEP**: AWS IAM role for Rekognition liveness (see `docs/AWS_IAM_LIVENESS_SETUP.md`)
- ⚠️ **MANUAL STEP**: Backend environment variables configured

## Deployment Steps

### Step 1: Deploy Backend to Staging

```powershell
cd backend

# Build the backend
corepack yarn install
corepack yarn build

# Deploy to staging
.\deploy-staging.ps1
```

### Step 2: Run Database Migration

SSH into staging server and run the SQL script:

```bash
ssh deployer@nedaccess.today-ww.net

# Connect to database and run script
sqlcmd -S w3.today-ww.net -d nedaccess -U nedaccess_user -P 'YOUR_PASSWORD' -i /var/www/backend-staging/current/sql/insert_user_portal_feature_flag.sql
```

Or manually insert via SQL management tool:

```sql
INSERT INTO aws_config (config_key, config_value, value_type, category, description, is_sensitive)
VALUES (
  'enable_user_portal',
  'false',
  'boolean',
  'feature_flags',
  'Master toggle for entire user self-service portal (dashboard, products, KYC, applications, vault)',
  0
);
```

### Step 3: Configure AWS IAM (One-Time Setup)

Follow the comprehensive guide: **[docs/AWS_IAM_LIVENESS_SETUP.md](./AWS_IAM_LIVENESS_SETUP.md)**

Quick summary:
1. Create IAM policy with Rekognition permissions
2. Create IAM role
3. Configure trust relationship
4. Grant backend user assume-role permission
5. Copy Role ARN

### Step 4: Update Backend Environment Variables

Edit `/var/www/backend-staging/shared/.env`:

```bash
# AWS Rekognition Face Liveness
LIVENESS_MODE=rekognition
LIVENESS_STS_ROLE_ARN=arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccess-Backend-Liveness-Role
LIVENESS_CONFIDENCE_THRESHOLD=80
LIVENESS_PASS_THRESHOLD=80
LIVENESS_SESSION_DURATION_SECONDS=900
LIVENESS_CREDS_TTL_MIN=15
REQUIRE_LIVENESS=false
BYPASS_LIVELINESS=false
AWS_REGION=us-east-1
```

Restart backend:

```bash
ssh deployer@nedaccess.today-ww.net "pm2 restart backend-staging && pm2 logs backend-staging --lines 20"
```

### Step 5: Deploy Frontend to Staging

```powershell
cd frontend

# Build the frontend
corepack yarn install
corepack yarn build

# Deploy to staging
.\deploy-staging.ps1
```

### Step 6: Verify Deployment

#### Check Backend Health

```bash
ssh deployer@nedaccess.today-ww.net "curl -s http://127.0.0.1:4001/healthz"
```

Expected: `{"status":"ok"}`

#### Check Feature Flags Endpoint

```bash
curl -s https://nedaccess.today-ww.net/api/feature-flags
```

Expected:
```json
{
  "flags": {
    "enable_user_portal": false
  }
}
```

#### Check PM2 Status

```bash
ssh deployer@nedaccess.today-ww.net "pm2 status"
```

All services should show `online`.

### Step 7: Test Liveness API (Before Enabling Portal)

Test that liveness endpoints work:

```bash
# Get auth token first (login as test user)
curl -X POST https://nedaccess.today-ww.net/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"password","authSource":"local"}' \
  -c cookies.txt

# Test liveness start endpoint
curl -X POST https://nedaccess.today-ww.net/api/kyc/liveness/start \
  -H "Content-Type: application/json" \
  -b cookies.txt
```

Expected: Session created with credentials returned.

### Step 8: Enable User Portal (Gradual Rollout)

#### Via Admin UI

1. Login as admin
2. Navigate to `https://nedaccess.today-ww.net/admin/aws-config`
3. Filter by category: `feature_flags`
4. Find `enable_user_portal` row
5. Click **Edit**
6. Change `config_value` to `true`
7. Click **Update**

#### Via SQL (Alternative)

```sql
UPDATE aws_config 
SET config_value = 'true', updated_by = 'admin', updated_at = GETUTCDATE() 
WHERE config_key = 'enable_user_portal';
```

### Step 9: Verify User Portal Access

1. Login as regular user (not agent)
2. Navigate to `https://nedaccess.today-ww.net/dashboard`
3. **Before enabling**: Should show "Services Coming Soon"
4. **After enabling** (wait 5 minutes for cache): Should show actual dashboard
5. Test routes:
   - `/dashboard` - User dashboard
   - `/products` - Product listings
   - `/kyc-verify` - KYC flow (with liveness)
   - `/vault` - Document vault
   - `/applications/submitted` - Applications

### Step 10: Test End-to-End KYC with Liveness

1. Login as user
2. Navigate to `/kyc-verify`
3. Complete consent step
4. Upload ID documents
5. **NEW**: Complete AWS Face Liveness check
   - Follow on-screen instructions
   - Complete oval face challenge
   - Verify success message
6. Continue with data entry
7. Submit KYC

Verify in database:

```sql
SELECT TOP 10 
  lv.id,
  lv.aws_session_id,
  lv.status,
  lv.confidence_score,
  lv.selfie_similarity,
  lv.id_front_similarity,
  ks.user_id,
  lv.created_at
FROM liveness_verifications lv
JOIN kyc_sessions ks ON ks.id = lv.kyc_session_id
ORDER BY lv.created_at DESC;
```

## Monitoring Post-Deployment

### PM2 Logs

```bash
# Backend logs
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --lines 50"

# Frontend logs  
ssh deployer@nedaccess.today-ww.net "pm2 logs frontend-staging --lines 50"

# Real-time monitoring
ssh deployer@nedaccess.today-ww.net "pm2 monit"
```

### Database Monitoring

```sql
-- Check feature flag status
SELECT * FROM aws_config WHERE config_key = 'enable_user_portal';

-- Check liveness verification success rate
SELECT 
  status,
  COUNT(*) as count,
  AVG(confidence_score) as avg_confidence,
  MIN(confidence_score) as min_confidence,
  MAX(confidence_score) as max_confidence
FROM liveness_verifications
WHERE created_at > DATEADD(day, -7, GETUTCDATE())
GROUP BY status;

-- Recent liveness sessions
SELECT TOP 20
  lv.id,
  u.email,
  lv.status,
  lv.confidence_score,
  lv.created_at
FROM liveness_verifications lv
JOIN kyc_sessions ks ON ks.id = lv.kyc_session_id
JOIN users u ON u.id = ks.user_id
ORDER BY lv.created_at DESC;
```

### Application Logs

Check for errors in backend logs:

```bash
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging --err --lines 50"
```

Look for:
- `Error fetching feature flags`
- `Error checking feature flag`
- `Failed to create liveness session`
- `Failed to get liveness results`

## Rollback Procedures

### Emergency: Disable User Portal

Fastest way to disable all user self-service features:

```sql
UPDATE aws_config 
SET config_value = 'false', updated_by = 'admin', updated_at = GETUTCDATE() 
WHERE config_key = 'enable_user_portal';
```

Changes take effect within 5 minutes (frontend cache TTL).

### Full Rollback: Revert to Previous Release

```bash
ssh deployer@nedaccess.today-ww.net

# Backend rollback
cd /var/www/backend-staging
ls -lt releases/  # Find previous release
rm -f current
ln -s releases/PREVIOUS_TIMESTAMP current
pm2 restart backend-staging

# Frontend rollback
cd /var/www/frontend-staging
ls -lt releases/
rm -f current
ln -s releases/PREVIOUS_TIMESTAMP current
pm2 restart frontend-staging
```

## Production Deployment

After successful staging testing:

### Step 1: Deploy Backend to Production

```powershell
cd backend
.\deploy-production.ps1
```

### Step 2: Run Database Migration (Production)

```bash
ssh nedaccessprodww1@102.218.213.62

sqlcmd -S PROD_DB_SERVER -d nedaccess -U nedaccess_user -P 'PROD_PASSWORD' -i /var/www/backend-production/current/sql/insert_user_portal_feature_flag.sql
```

### Step 3: Configure Production Environment

Edit `/var/www/backend-production/shared/.env`:

```bash
LIVENESS_MODE=rekognition
LIVENESS_STS_ROLE_ARN=arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccess-Backend-Liveness-Role
LIVENESS_CONFIDENCE_THRESHOLD=80
REQUIRE_LIVENESS=true
BYPASS_LIVELINESS=false
AWS_REGION=us-east-1
```

Restart:

```bash
pm2 restart backend-production
pm2 logs backend-production --lines 20
```

### Step 4: Deploy Frontend to Production

```powershell
cd frontend
.\deploy-production.ps1
```

### Step 5: Enable Production Portal

Via admin UI at `https://nedaccess.today.com.na/admin/aws-config`:
- Set `enable_user_portal` to `true`

### Step 6: Monitor Production

```bash
# Check logs
ssh nedaccessprodww1@102.218.213.62 "pm2 logs backend-production --lines 100"

# Monitor CloudWatch (if enabled)
# Check for Rekognition API errors
```

## Troubleshooting

### User Portal Shows "Coming Soon" Even After Enabling

**Cause**: Frontend cache (5-minute TTL)

**Solution**: 
1. Wait 5 minutes
2. Hard refresh browser (Ctrl+Shift+R)
3. Check feature flag value in database
4. Check `/api/feature-flags` endpoint

### Liveness Session Creation Fails

**Cause**: IAM role ARN incorrect or permissions missing

**Solution**:
1. Verify `LIVENESS_STS_ROLE_ARN` in `.env`
2. Test role assumption manually (see AWS IAM setup guide)
3. Check PM2 logs for detailed error
4. Verify AWS credentials are valid

### High Liveness Failure Rate

**Possible causes**:
- Users have poor lighting
- Users not following instructions
- Threshold too high

**Solution**:
- Lower `LIVENESS_CONFIDENCE_THRESHOLD` (try 70 instead of 80)
- Add user guidance in UI
- Check AWS CloudWatch for rejection reasons

### Feature Flags Endpoint Returns Empty Object

**Cause**: Database table doesn't have feature_flags category

**Solution**:
```sql
-- Verify flag exists
SELECT * FROM aws_config WHERE config_key = 'enable_user_portal';

-- If missing, insert it
INSERT INTO aws_config (config_key, config_value, value_type, category, description, is_sensitive)
VALUES ('enable_user_portal', 'false', 'boolean', 'feature_flags', 'Master toggle for user portal', 0);
```

## Performance Considerations

- **Feature flag caching**: 5-minute TTL reduces database load
- **AWS Liveness cost**: ~$0.03 per KYC verification
- **Database queries**: Feature flags fetched once per 5 minutes per user session
- **PM2 memory**: Monitor with `pm2 monit` - each worker should use < 500MB

## Security Notes

- Feature flags are public (non-sensitive) - no auth required
- Liveness endpoints require authentication
- AWS credentials are temporary (15-minute TTL)
- Role ARN stored in environment variables (never hardcoded)
- Trust relationship restricts role assumption

## Success Metrics

Monitor these after deployment:
- User portal access rate (dashboard views)
- KYC completion rate with liveness
- Liveness success/failure rate
- Average liveness confidence score
- Time to complete KYC (with vs without liveness)
- AWS Rekognition API costs

## Support

If issues persist:
1. Check PM2 logs first
2. Verify database records
3. Test AWS IAM role manually
4. Check CloudWatch logs (if enabled)
5. Review `docs/AWS_IAM_LIVENESS_SETUP.md`
