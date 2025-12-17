# --- config ---
$ServerIP    = "102.218.213.61"           # WireGuard IP of the server
$SshUser     = "deployer"
$SshPort     = 22                   # or your SSH port over WG
$SshKeyPath  = "$HOME\.ssh\id_ed25519"  # path to your private key

$RemoteUpload = "/var/www/backend-staging/uploads/build.tgz"
$RemoteBase   = "/var/www/backend-staging"

# --- build (CI on your PC) ---
corepack enable | Out-Null
corepack prepare yarn@4.10.3 --activate | Out-Null
yarn -v
cd ..
yarn install
cd backend
yarn build

# --- package only what runtime needs ---
if (Test-Path build.tgz) { Remove-Item build.tgz -Force }

# Create production-ready ecosystem.config.js - UTF8 without BOM
$productionEcosystemConfig = @"
module.exports = {
  apps: [
    {
      name: 'backend-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/server.js',
      env: { 
        NODE_ENV: 'production', 
        PORT: process.env.PORT || '4001',
        HOST: '0.0.0.0'
      }
    },
    {
      name: 'ocr-worker-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/workers/textractWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production',
        OCR_QUEUE_CONCURRENCY: 5
      }
    },
    {
      name: 'textract-worker-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/workers/textractWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'textract-polling-worker-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/workers/textractPollingWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
}
"@
[System.IO.File]::WriteAllText("ecosystem.config.js", $productionEcosystemConfig, [System.Text.UTF8Encoding]::new($false))

# Create .yarnrc.yml to ensure node_modules (not PnP) - UTF8 without BOM
$yarnrcConfig = @"
nodeLinker: node-modules
"@
[System.IO.File]::WriteAllText(".yarnrc.yml", $yarnrcConfig, [System.Text.UTF8Encoding]::new($false))

tar -czf build.tgz `
  ecosystem.config.js `
  .yarnrc.yml `
  package.json yarn.lock `
  dist `
  src/*.json `
  dist/*.json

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

$remoteCmdLines = @(
  'set -euo pipefail',
  'echo "[REMOTE] Starting deploy on $(hostname) at $(date -Is)"',
  'rel=/var/www/backend-staging/releases/$(date +%Y%m%d%H%M%S)',
  'echo "[REMOTE] Release dir: $rel"',
  'mkdir -p "$rel"',
  'echo "[REMOTE] Extracting build.tgz"',
  'tar xzf /var/www/backend-staging/uploads/build.tgz -C "$rel"',
  'echo "[REMOTE] Updating current symlink"',
  'rm -f /var/www/backend-staging/current',
  'ln -s "$rel" /var/www/backend-staging/current',
  'cd /var/www/backend-staging/current',
  'export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"',
  'echo "[REMOTE] Node: $(node -v 2>/dev/null || echo notfound), Yarn: $(yarn -v 2>/dev/null || echo notfound)"',
  'echo "[REMOTE] Using pre-configured .yarnrc.yml for node_modules"',
  'rm -f .pnp.cjs .pnp.loader.mjs || true',
  'if command -v corepack >/dev/null 2>&1; then',
  '  echo "[REMOTE] Using corepack yarn"',
  '  corepack enable >/dev/null 2>&1 || true',
  '  corepack prepare yarn@4.10.3 --activate >/dev/null 2>&1 || true',
  '  corepack yarn -v || true',
  '  echo "[REMOTE] Installing deps (immutable)"',
  '  corepack yarn install --immutable || corepack yarn install',
  'else',
  '  echo "[REMOTE] Corepack not found; using yarn"',
  '  yarn -v || true',
  '  echo "[REMOTE] Installing deps (frozen-lockfile)"',
  '  yarn install --frozen-lockfile || yarn install',
  'fi',
  'echo "[REMOTE] Verifying node_modules exists"',
  'if [ ! -d "node_modules" ]; then',
  '  echo "[REMOTE] ERROR: node_modules not found after install" >&2',
  '  exit 1',
  'fi',
  'echo "[REMOTE] Using pre-configured ecosystem.config.js"',
  'if command -v pm2 >/dev/null 2>&1; then',
  '  echo "[REMOTE] Restarting PM2 app backend-staging"',
  '  pm2 delete backend-staging >/dev/null 2>&1 || true',
  '  pm2 start ecosystem.config.js',
  '  pm2 save',
  '  echo "[REMOTE] Waiting 5 seconds for server to start..."',
  '  sleep 5',
  '  echo "[REMOTE] Testing health endpoint"',
  '  if curl -s http://127.0.0.1:4001/healthz >/dev/null; then',
  '    echo "[REMOTE] ✅ Health check passed"',
  '  else',
  '    echo "[REMOTE] ❌ Health check failed" >&2',
  '    pm2 logs backend-staging --lines 10 --nostream || true',
  '    exit 1',
  '  fi',
  '  echo "[REMOTE] PM2 status:"',
  '  pm2 status backend-staging || true',
  'else',
  '  echo "pm2 not found in PATH" >&2',
  '  exit 1',
  'fi',
  'echo "[REMOTE] Deploy finished successfully at $(date -Is)"'
)

# Create a temporary script file and execute it remotely
$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
$remoteScript = @'
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting deploy on $(hostname) at $(date -Is)"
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
  echo "[REMOTE] ✅ Copied .env from shared folder"
else
  echo "[REMOTE] ⚠️ WARNING: No shared/.env found!"
  echo "[REMOTE] Looking for .env in previous releases..."
  # Try to find a valid .env from a previous release
  for prev_env in /var/www/backend-staging/releases/*/.env; do
    if [ -f "$prev_env" ] && [ $(wc -c < "$prev_env") -gt 1000 ]; then
      cp "$prev_env" "$rel/.env"
      cp "$prev_env" "/var/www/backend-staging/shared/.env"
      echo "[REMOTE] ✅ Found and copied .env from $prev_env"
      break
    fi
  done
fi
# Verify .env exists and has required variables
if [ ! -f "$rel/.env" ]; then
  echo "[REMOTE] ❌ ERROR: No .env file found! Deployment cannot continue."
  echo "[REMOTE] Please manually copy .env to /var/www/backend-staging/shared/.env"
  exit 1
fi
env_size=$(wc -c < "$rel/.env")
if [ "$env_size" -lt 1000 ]; then
  echo "[REMOTE] ❌ ERROR: .env file too small ($env_size bytes). Missing variables?"
  echo "[REMOTE] Please update /var/www/backend-staging/shared/.env with full configuration"
  exit 1
fi
echo "[REMOTE] ✅ .env validated ($env_size bytes)"
echo "[REMOTE] Updating current symlink"
rm -f /var/www/backend-staging/current
ln -s "$rel" /var/www/backend-staging/current
cd /var/www/backend-staging/current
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
  NODE_ENV=production yarn typeorm migration:run -d dist/config/typeorm.ops.js || {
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
  echo "[REMOTE] Restarting PM2 apps (backend + all workers)"
  pm2 delete backend-staging >/dev/null 2>&1 || true
  pm2 delete ocr-worker-staging >/dev/null 2>&1 || true
  pm2 delete textract-worker-staging >/dev/null 2>&1 || true
  pm2 delete textract-polling-worker-staging >/dev/null 2>&1 || true
  pm2 start ecosystem.config.js
  pm2 save
  echo "[REMOTE] Waiting 5 seconds for server to start..."
  sleep 5
  echo "[REMOTE] Testing health endpoint"
  if curl -s http://127.0.0.1:4001/healthz >/dev/null; then
    echo "[REMOTE] ✅ Health check passed"
  else
    echo "[REMOTE] ❌ Health check failed" >&2
    pm2 logs backend-staging --lines 10 --nostream || true
    exit 1
  fi
  echo "[REMOTE] PM2 status:"
  pm2 status || true
else
  echo "pm2 not found in PATH" >&2
  exit 1
fi
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/backend-staging/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] ✅ Removed $((release_count - 15)) old releases"
else
  echo "[REMOTE] ℹ️  Only $release_count releases, no cleanup needed"
fi
echo "[REMOTE] Deploy finished successfully at $(date -Is)"
'@

[System.IO.File]::WriteAllText($tempScript, $remoteScript, [System.Text.UTF8Encoding]::new($false))
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy.sh && sed -i 's/\r$//' /tmp/deploy.sh && /tmp/deploy.sh"
Remove-Item $tempScript -Force
