# --- Production Configuration ---
$ServerIP    = "102.218.213.62"           # Production server IP
$SshUser     = "nedaccessprodww1"
$SshPort     = 22
$SshKeyPath  = "$HOME\.ssh\id_ed25519_prod"  # Production SSH key

$RemoteUpload = "/var/www/frontend-production/uploads/build.tgz"
$RemoteBase   = "/var/www/frontend-production"

# Lock working directory to the script's location (frontend/)
$ScriptDir = $PSScriptRoot
Set-Location $ScriptDir

# --- Safety Guard (Production) ---
Write-Host "⚠️  You are about to deploy FRONTEND to PRODUCTION." -ForegroundColor Yellow
Write-Host "    Target: $SshUser@$ServerIP" -ForegroundColor Yellow
$confirm = Read-Host "Type DEPLOY-PROD to continue (anything else will abort)"
if ($confirm -ne "DEPLOY-PROD") {
  Write-Host "Aborted." -ForegroundColor Red
  exit 1
}

# --- Build Phase (Local) ---
Write-Host "Building application for PRODUCTION..." -ForegroundColor Green
corepack enable | Out-Null
corepack prepare yarn@4.10.3 --activate | Out-Null
yarn -v
yarn install --immutable
yarn build

# --- Package for Deployment ---
Write-Host "Packaging application..." -ForegroundColor Green
if (Test-Path (Join-Path $ScriptDir "build.tgz")) { Remove-Item (Join-Path $ScriptDir "build.tgz") -Force }

# Create production-ready PM2 configuration for static site serving - UTF8 without BOM
$productionEcosystemConfig = @"
module.exports = {
  apps: [
    {
      name: 'frontend-production',
      cwd: '/var/www/frontend-production/current',
      script: 'npx',
      args: 'serve -s dist -l 3000',
      env: { 
        NODE_ENV: 'production', 
        PORT: '3000',
        HOST: '0.0.0.0'
      }
    }
  ]
}
"@
[System.IO.File]::WriteAllText((Join-Path $ScriptDir "ecosystem.config.cjs"), $productionEcosystemConfig, [System.Text.UTF8Encoding]::new($false))

# Create .yarnrc.yml to ensure node_modules (not PnP) - UTF8 without BOM
$yarnrcConfig = @"
nodeLinker: node-modules
"@
[System.IO.File]::WriteAllText((Join-Path $ScriptDir ".yarnrc.yml"), $yarnrcConfig, [System.Text.UTF8Encoding]::new($false))

# Package files for deployment (including .env)
tar -czf build.tgz `
  ecosystem.config.cjs `
  .yarnrc.yml `
  package.json yarn.lock `
  tsconfig.json tsconfig.app.json tsconfig.node.json `
  vite.config.ts `
  dist `
  .env

# --- Upload to Server ---
Write-Host "Uploading to PRODUCTION server..." -ForegroundColor Green
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- Deploy on Server ---
Write-Host "Deploying on PRODUCTION server..." -ForegroundColor Green

$sshExe  = "ssh"
$sshArgs = @("-i", $SshKeyPath, "-p", $SshPort, "-o", "StrictHostKeyChecking=no", "-o", "ServerAliveInterval=15", "$SshUser@$ServerIP")

# Ensure upload directory exists
& $sshExe @sshArgs "mkdir -p /var/www/frontend-production/uploads"

$remoteScript = @'
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting FRONTEND PRODUCTION deploy on $(hostname) at $(date -Is)"

REL=/var/www/frontend-production/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $REL"
mkdir -p "$REL"

echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/frontend-production/uploads/build.tgz -C "$REL"

echo "[REMOTE] Updating current symlink"
rm -f /var/www/frontend-production/current
ln -s "$REL" /var/www/frontend-production/current
cd /var/www/frontend-production/current

export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"
echo "[REMOTE] Node: $(node -v 2>/dev/null || echo notfound)"

# Install deps
rm -f .pnp.cjs .pnp.loader.mjs || true
if command -v corepack >/dev/null 2>&1; then
  corepack enable >/dev/null 2>&1 || true
  corepack yarn install --immutable || corepack yarn install
else
  yarn install --frozen-lockfile || yarn install
fi

# Copy dist to nginx static directory for production domain
echo "[REMOTE] Syncing dist to nginx static root"
mkdir -p /var/www/nedaccess.today.com.na/frontend/dist
rsync -a --delete dist/ /var/www/nedaccess.today.com.na/frontend/dist/
echo "[REMOTE] Static files updated"

# Restart frontend PM2 process
echo "[REMOTE] Restarting frontend-production PM2 process"
pm2 delete frontend-production >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs
pm2 save

echo "[REMOTE] Waiting 3 seconds for process to start..."
sleep 3

echo "[REMOTE] PM2 status:"
pm2 status || true

echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/frontend-production/releases
release_count=$(ls -1 | wc -l)
if [ "$release_count" -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] Removed $((release_count - 15)) old releases"
fi

echo "[REMOTE] Frontend PRODUCTION deploy finished successfully at $(date -Is)"
'@

$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
$remoteScriptLF = $remoteScript -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($tempScript, $remoteScriptLF, [System.Text.UTF8Encoding]::new($false))

scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy-frontend-production.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy-frontend-production.sh && /tmp/deploy-frontend-production.sh"
Remove-Item $tempScript -Force

Write-Host "PRODUCTION deployment completed successfully!" -ForegroundColor Green

