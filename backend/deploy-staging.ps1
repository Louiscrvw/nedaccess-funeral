# --- config ---
$ServerIP    = "102.218.213.61"           # WireGuard IP of the server
$SshUser     = "deployer"
$SshPort     = 22
$SshKeyPath  = "$HOME\.ssh\id_ed25519"

$RemoteUpload = "/var/www/backend-staging/uploads/build.tgz"
$RemoteBase   = "/var/www/backend-staging"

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

# Copy the static staging ecosystem config as ecosystem.config.js for bundling
Copy-Item (Join-Path $ScriptDir "ecosystem.staging.config.js") (Join-Path $ScriptDir "ecosystem.config.js") -Force

# Create .yarnrc.yml to ensure node_modules (not PnP) - UTF8 without BOM
$yarnrcConfig = "nodeLinker: node-modules`n"
[System.IO.File]::WriteAllText((Join-Path $ScriptDir ".yarnrc.yml"), $yarnrcConfig, [System.Text.UTF8Encoding]::new($false))

tar -czf build.tgz `
  ecosystem.config.js `
  .yarnrc.yml `
  package.json yarn.lock `
  dist `
  src/*.json `
  templates

# Clean up the temporary copy
Remove-Item (Join-Path $ScriptDir "ecosystem.config.js") -Force

# --- upload over WireGuard ---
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
echo "[REMOTE] Starting STAGING deploy on $(hostname) at $(date -Is)"
rel=/var/www/backend-staging/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $rel"
mkdir -p "$rel"
echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/backend-staging/uploads/build.tgz -C "$rel"
# Manage shared .env that persists across releases
mkdir -p /var/www/backend-staging/shared
# Seed shared/.env from current release if missing
if [ ! -f "/var/www/backend-staging/shared/.env" ]; then
  if [ -f "/var/www/backend-staging/current/.env" ]; then
    cp "/var/www/backend-staging/current/.env" "/var/www/backend-staging/shared/.env"
  fi
fi
# Copy the persisted .env into the new release (if it exists)
if [ -f "/var/www/backend-staging/shared/.env" ]; then
  cp "/var/www/backend-staging/shared/.env" "$rel/.env"
  echo "[REMOTE] Copied .env from shared folder"
else
  echo "[REMOTE] WARNING: No shared/.env found!"
  for prev_env in /var/www/backend-staging/releases/*/.env; do
    if [ -f "$prev_env" ] && [ $(wc -c < "$prev_env") -gt 1000 ]; then
      cp "$prev_env" "$rel/.env"
      cp "$prev_env" "/var/www/backend-staging/shared/.env"
      echo "[REMOTE] Found and copied .env from $prev_env"
      break
    fi
  done
fi
if [ ! -f "$rel/.env" ]; then
  echo "[REMOTE] ERROR: No .env file found! Deployment cannot continue." >&2
  exit 1
fi
env_size=$(wc -c < "$rel/.env")
if [ "$env_size" -lt 1000 ]; then
  echo "[REMOTE] ERROR: .env file too small ($env_size bytes). Missing variables?" >&2
  exit 1
fi
echo "[REMOTE] .env validated ($env_size bytes)"
echo "[REMOTE] Updating current symlink"
rm -f /var/www/backend-staging/current
ln -s "$rel" /var/www/backend-staging/current
cd /var/www/backend-staging/current
export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"
echo "[REMOTE] Node: $(node -v 2>/dev/null || echo notfound), Yarn: $(yarn -v 2>/dev/null || echo notfound)"
rm -f .pnp.cjs .pnp.loader.mjs || true
if command -v corepack >/dev/null 2>&1; then
  echo "[REMOTE] Using corepack yarn"
  corepack enable >/dev/null 2>&1 || true
  corepack prepare yarn@4.10.3 --activate >/dev/null 2>&1 || true
  corepack yarn -v || true
  echo "[REMOTE] Installing deps"
  corepack yarn install --immutable || corepack yarn install
else
  echo "[REMOTE] Using yarn"
  yarn install --frozen-lockfile || yarn install
fi
if [ ! -d "node_modules" ]; then
  echo "[REMOTE] ERROR: node_modules not found after install" >&2
  exit 1
fi
echo "[REMOTE] Running OPS database migrations"
if [ -f "dist/config/typeorm.ops.js" ]; then
  NODE_ENV=production node node_modules/.bin/typeorm migration:run -d dist/config/typeorm.ops.js || {
    echo "[REMOTE] OPS migration failed or no pending migrations (non-fatal)"
  }
else
  echo "[REMOTE] TypeORM OPS config not found, skipping OPS migrations"
fi
echo "[REMOTE] Running LOGS database migrations"
if [ -f "dist/config/typeorm.logs.js" ]; then
  NODE_ENV=production node node_modules/.bin/typeorm migration:run -d dist/config/typeorm.logs.js || {
    echo "[REMOTE] LOGS migration failed or no pending migrations (non-fatal)"
  }
else
  echo "[REMOTE] TypeORM LOGS config not found, skipping LOGS migrations"
fi
echo "[REMOTE] Syncing form dropdown values"
node dist/scripts/loadAllProductsAndDropdowns.js || {
  echo "[REMOTE] Dropdown sync failed (non-fatal)"
}
echo "[REMOTE] Seeding signature templates"
node dist/scripts/seedSignatureTemplates.js || {
  echo "[REMOTE] Signature template seeding failed (non-fatal)"
}
echo "[REMOTE] Seeding funeral TCS & Fixed signature templates"
node dist/scripts/seedFuneralCoverSignatureTemplates.js || {
  echo "[REMOTE] Funeral TCS/Fixed template seeding failed (non-fatal)"
}
echo "[REMOTE] Seeding dependant categories"
node dist/scripts/seedDependantCategories.js || {
  echo "[REMOTE] Dependant category seeding failed (non-fatal)"
}
echo "[REMOTE] Restarting PM2 apps (staging)"
pm2 delete backend-staging >/dev/null 2>&1 || true
pm2 delete ocr-worker-staging >/dev/null 2>&1 || true
pm2 delete textract-polling-worker-staging >/dev/null 2>&1 || true
pm2 delete textract-worker-staging >/dev/null 2>&1 || true
pm2 start ecosystem.config.js
pm2 restart kyc-worker-staging >/dev/null 2>&1 || true
pm2 save
echo "[REMOTE] Waiting 5 seconds for server to start..."
sleep 5
echo "[REMOTE] Testing health endpoint"
if curl -s http://127.0.0.1:4001/healthz >/dev/null; then
  echo "[REMOTE] Health check passed"
else
  echo "[REMOTE] Health check failed" >&2
  pm2 logs backend-staging --lines 10 --nostream || true
  exit 1
fi
echo "[REMOTE] PM2 status:"
pm2 status || true
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/backend-staging/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] Removed $((release_count - 15)) old releases"
fi
echo "[REMOTE] STAGING deploy finished successfully at $(date -Is)"
'@

$remoteScriptLF = $remoteScript -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($tempScript, $remoteScriptLF, [System.Text.UTF8Encoding]::new($false))
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy-staging.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy-staging.sh && /tmp/deploy-staging.sh"
Remove-Item $tempScript -Force
