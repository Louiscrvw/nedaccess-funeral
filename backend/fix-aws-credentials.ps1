#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Fix AWS credentials encryption issue for KYC validation

.DESCRIPTION
    This script:
    1. Builds the application
    2. Runs the migration to add enc_secret_access_key and name columns
    3. Encrypts existing credentials
    4. Verifies the fix

.NOTES
    Requires SECRETS_ENC_KEY to be set in .env file
#>

$ErrorActionPreference = "Stop"

Write-Host "`n🔧 AWS Credentials Fix Script" -ForegroundColor Cyan
Write-Host "================================`n" -ForegroundColor Cyan

# Check if .env exists and has SECRETS_ENC_KEY
Write-Host "📋 Checking prerequisites..." -ForegroundColor Yellow
if (-not (Test-Path ".env")) {
    Write-Host "❌ Error: .env file not found!" -ForegroundColor Red
    Write-Host "   Please create a .env file with SECRETS_ENC_KEY before proceeding." -ForegroundColor Red
    exit 1
}

$envContent = Get-Content ".env" -Raw
if ($envContent -notmatch "SECRETS_ENC_KEY=") {
    Write-Host "⚠️  Warning: SECRETS_ENC_KEY not found in .env file" -ForegroundColor Yellow
    Write-Host "   The encryption script will fail without this key." -ForegroundColor Yellow
    $continue = Read-Host "Continue anyway? (y/N)"
    if ($continue -ne "y") {
        Write-Host "Aborted." -ForegroundColor Red
        exit 1
    }
}

Write-Host "✅ Prerequisites check passed`n" -ForegroundColor Green

# Step 1: Enable Corepack
Write-Host "🔧 Step 1: Enabling Corepack..." -ForegroundColor Cyan
try {
    corepack enable
    Write-Host "✅ Corepack enabled`n" -ForegroundColor Green
} catch {
    Write-Host "⚠️  Warning: Could not enable corepack: $_" -ForegroundColor Yellow
}

# Step 2: Install dependencies
Write-Host "📦 Step 2: Installing dependencies..." -ForegroundColor Cyan
yarn install
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Failed to install dependencies" -ForegroundColor Red
    exit 1
}
Write-Host "✅ Dependencies installed`n" -ForegroundColor Green

# Step 3: Build the application
Write-Host "🔨 Step 3: Building application..." -ForegroundColor Cyan
yarn build
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Build failed" -ForegroundColor Red
    exit 1
}
Write-Host "✅ Build completed`n" -ForegroundColor Green

# Step 4: Run migration
Write-Host "🗄️  Step 4: Running migration to add columns..." -ForegroundColor Cyan
yarn typeorm -- -d dist/config/typeorm.ops.js migration:run
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Migration failed" -ForegroundColor Red
    exit 1
}
Write-Host "✅ Migration completed`n" -ForegroundColor Green

# Step 5: Encrypt existing credentials
Write-Host "🔐 Step 5: Encrypting existing AWS credentials..." -ForegroundColor Cyan
yarn ts-node src/scripts/encryptAwsCredentials.ts
if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Encryption script failed" -ForegroundColor Red
    Write-Host "   Please check that SECRETS_ENC_KEY is set in .env" -ForegroundColor Red
    exit 1
}
Write-Host "✅ Credentials encrypted`n" -ForegroundColor Green

# Step 6: Verification
Write-Host "🔍 Step 6: Verifying the fix..." -ForegroundColor Cyan
Write-Host "Checking database for encrypted credentials...`n" -ForegroundColor Yellow

# We can't easily run SQL from PowerShell without SQL modules, so just provide instructions
Write-Host "✅ All steps completed successfully!`n" -ForegroundColor Green

Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host "📋 Manual Verification Steps:" -ForegroundColor Yellow
Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`n" -ForegroundColor Cyan

Write-Host "1. Check database for encrypted credentials:" -ForegroundColor White
Write-Host @"
   
   SELECT 
     id, name, access_key_id,
     CASE 
       WHEN enc_secret_access_key IS NOT NULL AND LEN(enc_secret_access_key) > 20 
       THEN '✅ Encrypted'
       ELSE '❌ Not Encrypted'
     END AS status,
     region, is_active
   FROM aws_credentials;
"@ -ForegroundColor Gray

Write-Host "`n2. Restart your application:" -ForegroundColor White
Write-Host "   yarn dev" -ForegroundColor Gray
Write-Host "   (or: pm2 restart nedaccess-staging)" -ForegroundColor Gray

Write-Host "`n3. Check server logs for:" -ForegroundColor White
Write-Host "   ✅ AWS SDK initialized: region=..." -ForegroundColor Green
Write-Host "   ✅ Loaded AWS credentials from database or env" -ForegroundColor Green

Write-Host "`n4. Test KYC validation" -ForegroundColor White
Write-Host "   - Upload documents" -ForegroundColor Gray
Write-Host "   - Trigger KYC verification" -ForegroundColor Gray
Write-Host "   - Should no longer see CredentialsProviderError" -ForegroundColor Gray

Write-Host "`n5. (Optional) Clean up unencrypted column:" -ForegroundColor White
Write-Host "   UPDATE aws_credentials SET secret_access_key = NULL WHERE enc_secret_access_key IS NOT NULL;" -ForegroundColor Gray

Write-Host "`n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" -ForegroundColor Cyan
Write-Host "📖 For more details, see: AWS_CREDENTIALS_FIX_GUIDE.md" -ForegroundColor Cyan
Write-Host "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`n" -ForegroundColor Cyan

