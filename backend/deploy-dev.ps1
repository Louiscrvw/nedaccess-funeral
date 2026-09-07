# Deploys the backend to the shared Ubuntu dev machine on the LAN, following
# the same build -> package -> scp -> remote-release pattern as deploy-staging.ps1,
# just pointed at the dev box instead of the staging server, and without TLS.
# SSH uses password auth (prompt once, or DEV_SSH_PASSWORD). No key file.
#
# One-time server prep (Node/Yarn/Docker/Nginx/dir structure/.env) is handled by
# deploy/dev/setup-dev-server.sh - run that once before the first deploy.
#
# --- config ---
$ServerIP    = "192.168.0.197"
$SshUser     = "crvw-ai"
$SshPort     = 22
# Password auth (no SSH key). Set DEV_SSH_PASSWORD to skip the prompt.

$RemoteUpload = "/var/www/backend-dev/uploads/build.tgz"
$RemoteBase   = "/var/www/backend-dev"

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
$env:Path = "$(Join-Path $ScriptDir 'node_modules\.bin');$(Join-Path $ScriptDir '..\node_modules\.bin');$env:Path"
yarn build

# --- package only what runtime needs ---
if (Test-Path (Join-Path $ScriptDir "build.tgz")) { Remove-Item (Join-Path $ScriptDir "build.tgz") -Force }

# Write the dev ecosystem config as ecosystem.config.js for bundling.
# Mirrors ecosystem.staging.config.js / ecosystem.production.config.js so dev
# runs the same background workers (OCR queue, Textract polling, KYC queue,
# Credit Check queue) instead of just the API server.
$ecosystemContent = @'
module.exports = {
  apps: [
    {
      name: 'backend-dev',
      cwd: '/var/www/backend-dev/current',
      script: 'node dist/server.js',
      env: {
        NODE_ENV: 'development',
        PORT: '3000',
        HOST: '127.0.0.1'
      }
    },
    {
      name: 'ocr-worker-dev',
      cwd: '/var/www/backend-dev/current',
      script: 'node dist/workers/textractWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'development',
        OCR_QUEUE_CONCURRENCY: 5
      }
    },
    {
      name: 'textract-polling-worker-dev',
      cwd: '/var/www/backend-dev/current',
      script: 'node dist/workers/textractPollingWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'development'
      }
    },
    {
      name: 'kyc-worker-dev',
      cwd: '/var/www/backend-dev/current',
      script: 'node dist/workers/kycWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'development'
      }
    },
    {
      name: 'credit-check-worker-dev',
      cwd: '/var/www/backend-dev/current',
      script: 'node dist/workers/creditCheckWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'development'
      }
    }
  ]
};
'@
[System.IO.File]::WriteAllText((Join-Path $ScriptDir "ecosystem.config.js"), $ecosystemContent, [System.Text.UTF8Encoding]::new($false))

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

# --- password for LAN SSH (prompt once; do not use a key) ---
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
& $sshExe @sshArgs "mkdir -p /var/www/backend-dev/uploads /var/www/backend-dev/shared /var/www/backend-dev/releases"
& scp @scpArgs build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- activate release + PM2 reload on server ---
$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
$remoteScript = @'
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting DEV deploy on $(hostname) at $(date -Is)"
rel=/var/www/backend-dev/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $rel"
mkdir -p "$rel"
echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/backend-dev/uploads/build.tgz -C "$rel"

# Manage shared .env that persists across releases
mkdir -p /var/www/backend-dev/shared
if [ ! -f "/var/www/backend-dev/shared/.env" ]; then
  if [ -f "/var/www/backend-dev/current/.env" ]; then
    cp "/var/www/backend-dev/current/.env" "/var/www/backend-dev/shared/.env"
  fi
fi
if [ -f "/var/www/backend-dev/shared/.env" ]; then
  cp "/var/www/backend-dev/shared/.env" "$rel/.env"
  echo "[REMOTE] Copied .env from shared folder"
else
  echo "[REMOTE] ERROR: No shared/.env found! Create /var/www/backend-dev/shared/.env first (see backend/.env.example)." >&2
  exit 1
fi

echo "[REMOTE] Updating current symlink"
rm -f /var/www/backend-dev/current
ln -s "$rel" /var/www/backend-dev/current
cd /var/www/backend-dev/current

export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"
echo "[REMOTE] Node: $(node -v 2>/dev/null || echo notfound), Yarn: $(yarn -v 2>/dev/null || echo notfound)"
rm -f .pnp.cjs .pnp.loader.mjs || true
if command -v corepack >/dev/null 2>&1; then
  corepack enable >/dev/null 2>&1 || true
  corepack prepare yarn@4.10.3 --activate >/dev/null 2>&1 || true
  corepack yarn install --immutable || corepack yarn install
else
  yarn install --frozen-lockfile || yarn install
fi
if [ ! -d "node_modules" ]; then
  echo "[REMOTE] ERROR: node_modules not found after install" >&2
  exit 1
fi

echo "[REMOTE] Running OPS database migrations"
if [ -f "dist/config/typeorm.ops.js" ]; then
  if ! NODE_ENV=development node node_modules/.bin/typeorm migration:run -d dist/config/typeorm.ops.js; then
    echo "[REMOTE] ERROR: OPS migration failed. Deploy aborted - DB schema may be incomplete." >&2
    exit 1
  fi
else
  echo "[REMOTE] ERROR: dist/config/typeorm.ops.js not found - build is broken" >&2
  exit 1
fi
echo "[REMOTE] Running LOGS database migrations"
if [ -f "dist/config/typeorm.logs.js" ]; then
  if ! NODE_ENV=development node node_modules/.bin/typeorm migration:run -d dist/config/typeorm.logs.js; then
    echo "[REMOTE] ERROR: LOGS migration failed. Deploy aborted - DB schema may be incomplete." >&2
    exit 1
  fi
else
  echo "[REMOTE] ERROR: dist/config/typeorm.logs.js not found - build is broken" >&2
  exit 1
fi

echo "[REMOTE] Restarting PM2 apps (dev): backend + ocr/textract-polling/kyc/credit-check workers"
pm2 delete backend-dev ocr-worker-dev textract-polling-worker-dev kyc-worker-dev credit-check-worker-dev >/dev/null 2>&1 || true
pm2 start ecosystem.config.js
pm2 save

echo "[REMOTE] Waiting 5 seconds for server to start..."
sleep 5
echo "[REMOTE] Testing health endpoint"
if curl -s http://127.0.0.1:3000/healthz >/dev/null; then
  echo "[REMOTE] Health check passed"
else
  echo "[REMOTE] Health check failed" >&2
  pm2 logs backend-dev --lines 20 --nostream || true
  exit 1
fi
pm2 status || true

echo "[REMOTE] Cleaning up old releases (keeping last 5)"
cd /var/www/backend-dev/releases
release_count=$(ls -1 | wc -l)
if [ "$release_count" -gt 5 ]; then
  ls -t | tail -n +6 | xargs -I {} rm -rf {}
fi
echo "[REMOTE] DEV deploy finished successfully at $(date -Is)"
'@

$remoteScriptLF = $remoteScript -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($tempScript, $remoteScriptLF, [System.Text.UTF8Encoding]::new($false))
& scp @scpArgs $tempScript "$SshUser@$ServerIP`:/tmp/deploy-dev.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy-dev.sh && /tmp/deploy-dev.sh"
Remove-Item $tempScript -Force
} finally {
  Remove-Item Env:NEDACCESS_SSH_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:SSH_ASKPASS -ErrorAction SilentlyContinue
  Remove-Item Env:SSH_ASKPASS_REQUIRE -ErrorAction SilentlyContinue
  if (Test-Path $askPassPath) { Remove-Item $askPassPath -Force }
}