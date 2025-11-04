#!/usr/bin/env pwsh
# Safe Deployment Wrapper
# This script validates configuration before running deployment

Write-Host "🛡️  Safe Deployment Script" -ForegroundColor Cyan
Write-Host "=========================`n" -ForegroundColor Cyan

# Step 1: Run validation
Write-Host "Step 1: Validating configuration..." -ForegroundColor Yellow
& .\scripts\validate-deployment-config.ps1

if ($LASTEXITCODE -ne 0) {
    Write-Host "`n❌ Validation failed. Deployment aborted." -ForegroundColor Red
    Write-Host "Please fix the issues above and try again.`n" -ForegroundColor Red
    exit 1
}

# Step 2: Confirm deployment
Write-Host "`nStep 2: Deployment confirmation" -ForegroundColor Yellow
$confirmation = Read-Host "Do you want to proceed with deployment to STAGING? (yes/no)"

if ($confirmation -ne "yes") {
    Write-Host "❌ Deployment cancelled by user." -ForegroundColor Yellow
    exit 0
}

# Step 3: Run deployment
Write-Host "`nStep 3: Running deployment..." -ForegroundColor Yellow
& .\deploy-staging.ps1

if ($LASTEXITCODE -ne 0) {
    Write-Host "`n❌ Deployment failed!" -ForegroundColor Red
    Write-Host "Check the logs above for error details.`n" -ForegroundColor Red
    exit 1
}

Write-Host "`n✅ Deployment completed successfully!" -ForegroundColor Green
Write-Host "🌐 Test your application at: http://verify.today-ww.net:4001/healthz`n" -ForegroundColor Cyan

