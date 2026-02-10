# AWS IAM Setup for Face Liveness

This guide walks through setting up AWS IAM roles and permissions for AWS Rekognition Face Liveness.

## Prerequisites

- AWS Account with admin access
- AWS CLI configured (optional but recommended)
- Backend application deployed and running

## Step 1: Create IAM Policy for Rekognition Liveness

### Via AWS Console

1. Navigate to **IAM** → **Policies** → **Create Policy**
2. Choose **JSON** tab
3. Paste the following policy:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "rekognition:StartFaceLivenessSession",
        "rekognition:GetFaceLivenessSessionResults"
      ],
      "Resource": "*"
    }
  ]
}
```

4. Click **Next**
5. Name: `NedAccess-Rekognition-Liveness-Policy`
6. Description: `Allows NedAccess to create and retrieve face liveness sessions`
7. Click **Create Policy**

### Via AWS CLI

```bash
aws iam create-policy \
  --policy-name NedAccess-Rekognition-Liveness-Policy \
  --policy-document '{
    "Version": "2012-10-17",
    "Statement": [
      {
        "Effect": "Allow",
        "Action": [
          "rekognition:StartFaceLivenessSession",
          "rekognition:GetFaceLivenessSessionResults"
        ],
        "Resource": "*"
      }
    ]
  }'
```

## Step 2: Create IAM Role for Backend Application

### Via AWS Console

1. Navigate to **IAM** → **Roles** → **Create Role**
2. **Trusted Entity Type**: AWS Account
3. **An AWS account**: This account (your account ID)
4. Click **Next**
5. **Attach Policies**:
   - Search for `NedAccess-Rekognition-Liveness-Policy`
   - Select the policy
6. Click **Next**
7. **Role name**: `NedAccess-Backend-Liveness-Role`
8. **Description**: `Role for NedAccess backend to assume for liveness operations`
9. Click **Create Role**

### Via AWS CLI

```bash
# Create trust policy file
cat > trust-policy.json << 'EOF'
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "AWS": "arn:aws:iam::YOUR_ACCOUNT_ID:root"
      },
      "Action": "sts:AssumeRole"
    }
  ]
}
EOF

# Create the role
aws iam create-role \
  --role-name NedAccess-Backend-Liveness-Role \
  --assume-role-policy-document file://trust-policy.json

# Attach the policy
aws iam attach-role-policy \
  --role-name NedAccess-Backend-Liveness-Role \
  --policy-arn arn:aws:iam::YOUR_ACCOUNT_ID:policy/NedAccess-Rekognition-Liveness-Policy
```

## Step 3: Configure Trust Relationship

You need to allow your backend application's IAM user/role to assume the liveness role.

### Option A: If Backend Uses IAM User

1. Go to **IAM** → **Roles** → **NedAccess-Backend-Liveness-Role**
2. Click **Trust Relationships** tab
3. Click **Edit Trust Policy**
4. Update the policy:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "AWS": "arn:aws:iam::YOUR_ACCOUNT_ID:user/nedaccess-backend-user"
      },
      "Action": "sts:AssumeRole"
    }
  ]
}
```

Replace `YOUR_ACCOUNT_ID` and `nedaccess-backend-user` with your values.

### Option B: If Backend Uses EC2 Instance Role

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "AWS": "arn:aws:iam::YOUR_ACCOUNT_ID:role/EC2-Backend-Role"
      },
      "Action": "sts:AssumeRole"
    }
  ]
}
```

### Option C: If Backend Uses ECS Task Role

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Service": "ecs-tasks.amazonaws.com"
      },
      "Action": "sts:AssumeRole"
    }
  ]
}
```

## Step 4: Grant Backend User Permission to Assume Role

The backend IAM user needs `sts:AssumeRole` permission.

### Via AWS Console

1. Go to **IAM** → **Users** → Select your backend user
2. Click **Add Permissions** → **Create Inline Policy**
3. Use JSON:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "sts:AssumeRole",
      "Resource": "arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccess-Backend-Liveness-Role"
    }
  ]
}
```

4. Name: `AssumeRekognitionLivenessRole`
5. Click **Create Policy**

### Via AWS CLI

```bash
cat > assume-role-policy.json << 'EOF'
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "sts:AssumeRole",
      "Resource": "arn:aws:iam::YOUR_ACCOUNT_ID:role/NedAccess-Backend-Liveness-Role"
    }
  ]
}
EOF

aws iam put-user-policy \
  --user-name nedaccess-backend-user \
  --policy-name AssumeRekognitionLivenessRole \
  --policy-document file://assume-role-policy.json
```

## Step 5: Get the Role ARN

### Via AWS Console

1. Go to **IAM** → **Roles** → **NedAccess-Backend-Liveness-Role**
2. Copy the **ARN** from the summary section
   - Format: `arn:aws:iam::123456789012:role/NedAccess-Backend-Liveness-Role`

### Via AWS CLI

```bash
aws iam get-role --role-name NedAccess-Backend-Liveness-Role --query 'Role.Arn' --output text
```

## Step 6: Configure Backend Environment

Add the Role ARN to your backend environment configuration:

### Staging (.env)

```bash
# AWS Rekognition Face Liveness
LIVENESS_MODE=rekognition
LIVENESS_STS_ROLE_ARN=arn:aws:iam::123456789012:role/NedAccess-Backend-Liveness-Role
LIVENESS_CONFIDENCE_THRESHOLD=80
LIVENESS_PASS_THRESHOLD=80
LIVENESS_SESSION_DURATION_SECONDS=900
LIVENESS_CREDS_TTL_MIN=15
REQUIRE_LIVENESS=false
BYPASS_LIVELINESS=false
```

### Production

Update `/var/www/backend-production/shared/.env`:

```bash
LIVENESS_MODE=rekognition
LIVENESS_STS_ROLE_ARN=arn:aws:iam::123456789012:role/NedAccess-Backend-Liveness-Role
LIVENESS_CONFIDENCE_THRESHOLD=80
REQUIRE_LIVENESS=true
BYPASS_LIVELINESS=false
```

## Step 7: Verify Setup

### Test Role Assumption

```bash
aws sts assume-role \
  --role-arn arn:aws:iam::123456789012:role/NedAccess-Backend-Liveness-Role \
  --role-session-name test-liveness-session
```

Expected output: Temporary credentials (AccessKeyId, SecretAccessKey, SessionToken)

### Test Backend API

1. Restart backend: `pm2 restart backend-staging`
2. Test liveness endpoint:

```bash
curl -X POST https://nedaccess.today-ww.net/api/kyc/liveness/start \
  -H "Cookie: accessToken=YOUR_TOKEN" \
  -H "Content-Type: application/json"
```

Expected response:
```json
{
  "kycSessionId": 123,
  "sessionId": "...",
  "region": "us-east-1",
  "credentials": {
    "accessKeyId": "...",
    "secretAccessKey": "...",
    "sessionToken": "..."
  }
}
```

## Troubleshooting

### Error: "User is not authorized to perform: sts:AssumeRole"

**Solution**: Grant backend user permission to assume the role (Step 4)

### Error: "AccessDenied: User is not authorized to perform: rekognition:StartFaceLivenessSession"

**Solution**: 
1. Verify the policy is attached to the role
2. Check trust relationship allows your user to assume the role

### Error: "InvalidParameterException: The role ARN is invalid"

**Solution**: 
1. Verify the ARN format: `arn:aws:iam::ACCOUNT_ID:role/ROLE_NAME`
2. Ensure the role exists in your AWS account

### Error: "ExpiredToken"

**Solution**: Check `LIVENESS_CREDS_TTL_MIN` setting (default: 15 minutes)

## Cost Estimation

AWS Rekognition Face Liveness pricing (as of 2024):
- **First 1,000 sessions/month**: $0.03 per session
- **1,001 - 10,000 sessions/month**: $0.025 per session
- **10,001+ sessions/month**: Contact AWS for volume pricing

**Example monthly costs**:
- 100 KYC verifications: ~$3
- 1,000 KYC verifications: ~$30
- 10,000 KYC verifications: ~$275

## Security Best Practices

1. **Use IAM Roles, not IAM Users** when possible (EC2, ECS, Lambda)
2. **Rotate credentials** regularly if using IAM users
3. **Enable CloudTrail** to audit Rekognition API calls
4. **Set up CloudWatch alarms** for unusual API usage
5. **Use separate roles** for staging and production
6. **Implement rate limiting** in backend to prevent abuse
7. **Store ARN in environment variables**, never hardcode

## Additional Resources

- [AWS Rekognition Face Liveness Documentation](https://docs.aws.amazon.com/rekognition/latest/dg/face-liveness.html)
- [AWS STS AssumeRole](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRole.html)
- [AWS IAM Best Practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html)
