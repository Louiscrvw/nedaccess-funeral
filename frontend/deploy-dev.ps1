# Deploys the frontend to the shared Ubuntu dev machine on the LAN, following
# the same build -> package -> scp -> remote-release pattern as deploy-staging.ps1.
# Nginx serves the built dist/ directly (see deploy/dev/nginx-nedaccess-dev.conf),
# so there's no PM2 "serve" process here - just a static file sync.
#
# One-time server prep (Node/Yarn/Docker/Nginx/dir structure) is handled by
# deploy/dev/setup-dev-server.sh - run that once before the first deploy.

Set-Location $PSScriptRoot

# --- Configuration ---
$ServerIP   = "192.168.0.197"
$SshUser    = "crvw-ai"
$SshPort    = 22
$SshKeyPath = "$HOME\.ssh\id_ed25519"

$RemoteUpload = "/var/www/frontend-dev/uploads/build.tgz"

$sshExe  = "ssh"
$sshArgs = @("-i", $SshKeyPath, "-p", $SshPort, "-o", "StrictHostKeyChecking=no", "$SshUser@$ServerIP")

# --- Build Phase (Local) ---
Write-Host "Building application..." -ForegroundColor Green
corepack enable | Out-Null
corepack prepare yarn@4.4.1 --activate | Out-Null
yarn -v
yarn install --immutable

# Default relative "/api" base URL - Nginx proxies /api/* to the backend
# (see deploy/dev/nginx-nedaccess-dev.conf). Override by creating .env.production
# with a different VITE_API_BASE_URL if needed.
yarn build

# --- Package for Deployment ---
Write-Host "Packaging application..." -ForegroundColor Green
if (Test-Path build.tgz) { Remove-Item build.tgz -Force }
tar -czf build.tgz dist

# --- Upload to Server ---
Write-Host "Uploading to server..." -ForegroundColor Green
& $sshExe @sshArgs "mkdir -p /var/www/frontend-dev/uploads"
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- Deploy on Server ---
Write-Host "Deploying on server..." -ForegroundColor Green

$remoteScript = @'
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting FRONTEND DEV deploy on $(hostname) at $(date -Is)"

REL=/tmp/frontend-dev-release-$(date +%Y%m%d%H%M%S)
mkdir -p "$REL"
echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/frontend-dev/uploads/build.tgz -C "$REL"

echo "[REMOTE] Syncing dist to nginx doc root"
mkdir -p /var/www/nedaccess/frontend/dist
rsync -a --delete "$REL/dist/" /var/www/nedaccess/frontend/dist/
rm -rf "$REL"

echo "[REMOTE] Reloading Nginx"
sudo nginx -t && sudo systemctl reload nginx

echo "[REMOTE] Frontend DEV deploy finished successfully at $(date -Is)"
'@

$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
$remoteScriptLF = $remoteScript -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($tempScript, $remoteScriptLF, [System.Text.UTF8Encoding]::new($false))

scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy-frontend-dev.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy-frontend-dev.sh && /tmp/deploy-frontend-dev.sh"
Remove-Item $tempScript -Force

Write-Host "Deployment completed successfully!" -ForegroundColor Green
Write-Host "Visit http://$ServerIP/" -ForegroundColor Cyan
