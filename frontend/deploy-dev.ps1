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
# Password auth (no SSH key). Set DEV_SSH_PASSWORD to skip the prompt.

$RemoteUpload = "/var/www/frontend-dev/uploads/build.tgz"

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

if ($env:DEV_SSH_PASSWORD) {
  $sshPassword = $env:DEV_SSH_PASSWORD
} else {
  $secure = Read-Host "Password for ${SshUser}@${ServerIP}" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    $sshPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}
if ([string]::IsNullOrWhiteSpace($sshPassword)) {
  throw "SSH password is required (set DEV_SSH_PASSWORD or enter it when prompted)."
}

$askPassPath = Join-Path $env:TEMP "nedaccess-ssh-askpass.cmd"
$askPassBody = "@echo off`r`npowershell.exe -NoProfile -Command `"[Console]::Out.Write([Environment]::GetEnvironmentVariable('NEDACCESS_SSH_PASSWORD','Process'))`"`r`n"
[System.IO.File]::WriteAllText($askPassPath, $askPassBody, [System.Text.UTF8Encoding]::new($false))
$env:NEDACCESS_SSH_PASSWORD = $sshPassword
$env:SSH_ASKPASS = $askPassPath
$env:SSH_ASKPASS_REQUIRE = "force"
$env:DISPLAY = "localhost:0"

$sshExe  = "ssh"
$sshArgs = @(
  "-p", $SshPort,
  "-o", "StrictHostKeyChecking=no",
  "-o", "PreferredAuthentications=password",
  "-o", "PubkeyAuthentication=no",
  "-o", "NumberOfPasswordPrompts=1",
  "$SshUser@$ServerIP"
)
$scpArgs = @(
  "-P", $SshPort,
  "-o", "StrictHostKeyChecking=no",
  "-o", "PreferredAuthentications=password",
  "-o", "PubkeyAuthentication=no",
  "-o", "NumberOfPasswordPrompts=1"
)

try {
& $sshExe @sshArgs "mkdir -p /var/www/frontend-dev/uploads"
& scp @scpArgs build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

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

& scp @scpArgs $tempScript "$SshUser@$ServerIP`:/tmp/deploy-frontend-dev.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy-frontend-dev.sh && /tmp/deploy-frontend-dev.sh"
Remove-Item $tempScript -Force
} finally {
  Remove-Item Env:NEDACCESS_SSH_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:SSH_ASKPASS -ErrorAction SilentlyContinue
  Remove-Item Env:SSH_ASKPASS_REQUIRE -ErrorAction SilentlyContinue
  if (Test-Path $askPassPath) { Remove-Item $askPassPath -Force }
}

Write-Host "Deployment completed successfully!" -ForegroundColor Green
Write-Host "Visit http://$ServerIP/" -ForegroundColor Cyan
