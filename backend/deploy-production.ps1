param(
  # Migrations are SKIPPED by default. Pass -RunMigrations to run pending
  # OPS/LOGS database migrations as part of this deploy.
  [switch]$RunMigrations
)

# --- Production Config ---
$ServerIP    = "102.218.213.62"           # Production server IP
$SshUser     = "nedaccessprodww1"
$SshPort     = 22
$SshKeyPath  = "$HOME\.ssh\id_ed25519_prod"

$RemoteUpload = "/var/www/backend-production/uploads/build.tgz"
$RemoteBase   = "/var/www/backend-production"

# Lock working directory to the script's location (backend/)
$ScriptDir = $PSScriptRoot
Set-Location $ScriptDir

# --- Safety Guard (Production) ---
Write-Host "⚠️  You are about to deploy BACKEND to PRODUCTION." -ForegroundColor Yellow
Write-Host "    Target: $SshUser@$ServerIP" -ForegroundColor Yellow
if ($RunMigrations) {
  Write-Host "    Migrations: WILL RUN (OPS + LOGS)" -ForegroundColor Red
} else {
  Write-Host "    Migrations: SKIPPED (pass -RunMigrations to run them)" -ForegroundColor Yellow
}
$confirm = Read-Host "Type DEPLOY-PROD to continue (anything else will abort)"
if ($confirm -ne "DEPLOY-PROD") {
  Write-Host "Aborted." -ForegroundColor Red
  exit 1
}

if ($RunMigrations) {
  $migrateConfirm = Read-Host "Type RUN-MIGRATIONS to confirm running database migrations (anything else will abort)"
  if ($migrateConfirm -ne "RUN-MIGRATIONS") {
    Write-Host "Aborted." -ForegroundColor Red
    exit 1
  }
}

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

# Copy the static production ecosystem config as ecosystem.config.js for bundling
Copy-Item (Join-Path $ScriptDir "ecosystem.production.config.js") (Join-Path $ScriptDir "ecosystem.config.js") -Force

# Create .yarnrc.yml to ensure node_modules (not PnP) - UTF8 without BOM
$yarnrcConfig = "nodeLinker: node-modules`n"
[System.IO.File]::WriteAllText((Join-Path $ScriptDir ".yarnrc.yml"), $yarnrcConfig, [System.Text.UTF8Encoding]::new($false))

tar -czf build.tgz `
  ecosystem.config.js `
  .yarnrc.yml `
  package.json yarn.lock `
  dist `
  src/*.json `
  templates `
  .env

# Clean up the temporary copy
Remove-Item (Join-Path $ScriptDir "ecosystem.config.js") -Force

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
mkdir -p /var/www/backend-production/shared
if [ -f "$rel/.env" ]; then
  cp "$rel/.env" "/var/www/backend-production/shared/.env"
  echo "[REMOTE] .env from tarball saved to shared/"
else
  echo "[REMOTE] WARNING: No .env in tarball!"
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
RUN_MIGRATIONS="${RUN_MIGRATIONS:-false}"
if [ "$RUN_MIGRATIONS" = "true" ]; then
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
else
  echo "[REMOTE] Skipping database migrations (RUN_MIGRATIONS not set — pass -RunMigrations to the deploy script to run them)"
fi
echo "[REMOTE] Syncing form dropdown values"
node dist/scripts/loadAllProductsAndDropdowns.js || {
  echo "[REMOTE] Dropdown sync failed (non-fatal)"
}
echo "[REMOTE] Seeding all signature templates (Funeral Cover, Personal Loan, VAF)"
node dist/scripts/seedSignatureTemplates.js || {
  echo "[REMOTE] Signature template seeding failed (non-fatal)"
}
echo "[REMOTE] Seeding funeral TCS & Fixed signature templates"
node dist/scripts/seedFuneralCoverSignatureTemplates.js || {
  echo "[REMOTE] Funeral TCS/Fixed template seeding failed (non-fatal)"
}
echo "[REMOTE] Restarting PM2 apps (production)"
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
  echo "[REMOTE] Health check passed"
else
  echo "[REMOTE] Health check failed" >&2
  pm2 logs backend-production --lines 10 --nostream || true
  exit 1
fi
echo "[REMOTE] PM2 status:"
pm2 status || true
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/backend-production/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] Removed $((release_count - 15)) old releases"
fi
echo "[REMOTE] PRODUCTION deploy finished successfully at $(date -Is)"
'@

$remoteScriptLF = $remoteScript -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($tempScript, $remoteScriptLF, [System.Text.UTF8Encoding]::new($false))
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy-production.sh"
$migrationsFlag = if ($RunMigrations) { "true" } else { "false" }
& $sshExe @sshArgs "chmod +x /tmp/deploy-production.sh && RUN_MIGRATIONS=$migrationsFlag /tmp/deploy-production.sh"
Remove-Item $tempScript -Force
