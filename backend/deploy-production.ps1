# --- Production Config ---
$ServerIP    = "102.218.213.62"           # Production server IP
$SshUser     = "nedaccessprodww1"
$SshPort     = 22
$SshKeyPath  = "$HOME\.ssh\id_ed25519_prod"  # Production SSH key

$RemoteUpload = "/var/www/backend-production/uploads/build.tgz"
$RemoteBase   = "/var/www/backend-production"

# Lock working directory to the script's location (backend/)
$ScriptDir = $PSScriptRoot
Set-Location $ScriptDir

# --- build (CI on your PC) ---
corepack enable | Out-Null
corepack prepare yarn@4.10.3 --activate | Out-Null
yarn -v
Set-Location (Join-Path $ScriptDir "..")
yarn install
Set-Location $ScriptDir
yarn build

# --- package only what runtime needs ---
if (Test-Path (Join-Path $ScriptDir "build.tgz")) { Remove-Item (Join-Path $ScriptDir "build.tgz") -Force }

# Create production-ready ecosystem.config.js - UTF8 without BOM
$productionEcosystemConfig = @"
module.exports = {
  apps: [
    {
      name: 'backend-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/server.js',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || '4000',
        HOST: '0.0.0.0'
      }
    },
    {
      name: 'ocr-worker-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/workers/textractWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production',
        OCR_QUEUE_CONCURRENCY: 5
      }
    },
    {
      name: 'textract-polling-worker-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/workers/textractPollingWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};
"@
[System.IO.File]::WriteAllText((Join-Path $ScriptDir "ecosystem.config.js"), $productionEcosystemConfig, [System.Text.UTF8Encoding]::new($false))

# Create .yarnrc.yml to ensure node_modules (not PnP) - UTF8 without BOM
$yarnrcConfig = @"
nodeLinker: node-modules
"@
[System.IO.File]::WriteAllText((Join-Path $ScriptDir ".yarnrc.yml"), $yarnrcConfig, [System.Text.UTF8Encoding]::new($false))

tar -czf build.tgz `
  ecosystem.config.js `
  .yarnrc.yml `
  package.json yarn.lock `
  dist `
  src/*.json `
  .env

# --- upload over SSH ---
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- activate release + PM2 reload on server ---
$sshExe  = "ssh"
$sshArgs = @(
  "-i", $SshKeyPath,
  "-p", $SshPort,
  "-o", "StrictHostKeyChecking=no",
  "-o", "ServerAliveInterval=15",
  "$SshUser@$ServerIP"
)

# Create a temporary script file and execute it remotely
$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
$remoteScript = @'
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting PRODUCTION deploy on $(hostname) at $(date -Is)"
rel=/var/www/backend-production/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $rel"
mkdir -p "$rel"
echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/backend-production/uploads/build.tgz -C "$rel"
# .env is included in tarball from local machine
# Backup to shared directory for reference
mkdir -p /var/www/backend-production/shared
if [ -f "$rel/.env" ]; then
  cp "$rel/.env" "/var/www/backend-production/shared/.env"
  echo "[REMOTE] .env from tarball saved to shared/"
else
  echo "[REMOTE] WARNING: No .env in tarball!"
  # Try to use shared .env as fallback
  if [ -f "/var/www/backend-production/shared/.env" ]; then
    cp "/var/www/backend-production/shared/.env" "$rel/.env"
    echo "[REMOTE] Using shared/.env as fallback"
  fi
fi
echo "[REMOTE] Updating current symlink"
rm -f /var/www/backend-production/current
ln -s "$rel" /var/www/backend-production/current
cd /var/www/backend-production/current
export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"
echo "[REMOTE] Node: $(node -v 2>/dev/null || echo notfound), Yarn: $(yarn -v 2>/dev/null || echo notfound)"
echo "[REMOTE] Using pre-configured .yarnrc.yml for node_modules"
rm -f .pnp.cjs .pnp.loader.mjs || true
if command -v corepack >/dev/null 2>&1; then
  echo "[REMOTE] Using corepack yarn"
  corepack enable >/dev/null 2>&1 || true
  corepack prepare yarn@4.10.3 --activate >/dev/null 2>&1 || true
  corepack yarn -v || true
  echo "[REMOTE] Installing deps (immutable)"
  corepack yarn install --immutable || corepack yarn install
else
  echo "[REMOTE] Corepack not found; using yarn"
  yarn -v || true
  echo "[REMOTE] Installing deps (frozen-lockfile)"
  yarn install --frozen-lockfile || yarn install
fi
echo "[REMOTE] Verifying node_modules exists"
if [ ! -d "node_modules" ]; then
  echo "[REMOTE] ERROR: node_modules not found after install" >&2
  exit 1
fi
echo "[REMOTE] Running database migrations"
if [ -f "dist/config/typeorm.ops.js" ]; then
  NODE_ENV=production yarn typeorm -- migration:run -d dist/config/typeorm.ops.js || {
    echo "[REMOTE] ⚠️ Migration failed or no pending migrations"
  }
else
  echo "[REMOTE] ⚠️ TypeORM config not found, skipping migrations"
fi
echo "[REMOTE] Syncing form dropdown values"
node dist/scripts/loadAllProductsAndDropdowns.js || {
  echo "[REMOTE] ⚠️ Dropdown sync failed (non-fatal)"
}
echo "[REMOTE] Using pre-configured ecosystem.config.js"
if command -v pm2 >/dev/null 2>&1; then
  echo "[REMOTE] Restarting PM2 apps (backend + OCR workers)"
  pm2 delete backend-production >/dev/null 2>&1 || true
  pm2 delete ocr-worker-production >/dev/null 2>&1 || true
  pm2 delete textract-polling-worker-production >/dev/null 2>&1 || true
  pm2 delete kyc-worker-production >/dev/null 2>&1 || true
  pm2 delete textract-worker-production >/dev/null 2>&1 || true
  pm2 start ecosystem.config.js
  pm2 save
  echo "[REMOTE] Waiting 5 seconds for server to start..."
  sleep 5
  echo "[REMOTE] Testing health endpoint"
  if curl -s http://127.0.0.1:4000/healthz >/dev/null; then
    echo "[REMOTE] ✅ Health check passed"
  else
    echo "[REMOTE] ❌ Health check failed" >&2
    pm2 logs backend-production --lines 10 --nostream || true
    exit 1
  fi
  echo "[REMOTE] PM2 status:"
  pm2 status || true
else
  echo "pm2 not found in PATH" >&2
  exit 1
fi
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/backend-production/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] ✅ Removed $((release_count - 15)) old releases"
else
  echo "[REMOTE] ℹ️  Only $release_count releases, no cleanup needed"
fi
echo "[REMOTE] PRODUCTION deploy finished successfully at $(date -Is)"
'@

# Normalize CRLF → LF so the bash script runs correctly on Linux
$remoteScriptLF = $remoteScript -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($tempScript, $remoteScriptLF, [System.Text.UTF8Encoding]::new($false))
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy.sh && sed -i 's/\r$//' /tmp/deploy.sh && /tmp/deploy.sh"
Remove-Item $tempScript -Force

