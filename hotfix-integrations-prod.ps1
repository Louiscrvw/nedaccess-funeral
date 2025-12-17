# Quick hotfix for production - Fix integrations.ts audit logging issue
# This patches ONLY the integrations.ts file without full redeployment

Write-Host "🔧 Building integrations.ts fix for production..." -ForegroundColor Cyan

# 1. Build the backend locally to get the fixed compiled file
Write-Host "`n1️⃣ Building backend locally..." -ForegroundColor Yellow
cd backend
corepack enable
corepack yarn build

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Build failed" -ForegroundColor Red
    exit 1
}

Write-Host "✅ Build complete" -ForegroundColor Green

# 2. Extract just the integrations.js file
Write-Host "`n2️⃣ Extracting integrations.js..." -ForegroundColor Yellow
$integrationsFile = "dist/routes/integrations.js"

if (-not (Test-Path $integrationsFile)) {
    Write-Host "❌ File not found: $integrationsFile" -ForegroundColor Red
    exit 1
}

Write-Host "✅ Found $integrationsFile" -ForegroundColor Green

# 3. Upload to production server
Write-Host "`n3️⃣ Uploading to production server..." -ForegroundColor Yellow
$prodServer = "nedaccessprodww1@102.218.213.62"
$currentRelease = "/var/www/backend-production/current"

# Create backup first
Write-Host "Creating backup of current integrations.js..." -ForegroundColor Cyan
ssh $prodServer "cp $currentRelease/dist/routes/integrations.js $currentRelease/dist/routes/integrations.js.backup-$(date +%Y%m%d-%H%M%S)"

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Backup failed" -ForegroundColor Red
    exit 1
}

# Upload the fixed file
Write-Host "Uploading fixed integrations.js..." -ForegroundColor Cyan
scp $integrationsFile "${prodServer}:${currentRelease}/dist/routes/integrations.js"

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Upload failed" -ForegroundColor Red
    exit 1
}

Write-Host "✅ File uploaded successfully" -ForegroundColor Green

# 4. Restart PM2
Write-Host "`n4️⃣ Restarting backend-production..." -ForegroundColor Yellow
ssh $prodServer "pm2 restart backend-production"

if ($LASTEXITCODE -ne 0) {
    Write-Host "❌ Restart failed" -ForegroundColor Red
    exit 1
}

Write-Host "✅ Backend restarted" -ForegroundColor Green

# 5. Wait and check health
Write-Host "`n5️⃣ Checking health..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

$health = ssh $prodServer "curl -s http://127.0.0.1:4000/healthz"
Write-Host "Health check response: $health"

if ($health -match '"status":"ok"') {
    Write-Host "`n✅ HOTFIX APPLIED SUCCESSFULLY!" -ForegroundColor Green
    Write-Host "The PATCH /integrations/applications/:id/status endpoint should now work." -ForegroundColor Green
} else {
    Write-Host "`n⚠️ Health check failed - check logs:" -ForegroundColor Yellow
    ssh $prodServer "pm2 logs backend-production --lines 20 --nostream"
}

Write-Host "`n📝 Rollback if needed:" -ForegroundColor Cyan
Write-Host "ssh $prodServer 'cp $currentRelease/dist/routes/integrations.js.backup-* $currentRelease/dist/routes/integrations.js && pm2 restart backend-production'" -ForegroundColor Gray

