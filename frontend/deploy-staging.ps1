# Change to the script's directory so all relative paths work correctly
Set-Location $PSScriptRoot

# --- Configuration ---
$ServerIP   = "102.218.213.61"
$SshUser    = "deployer"
$SshPort    = 22
$SshKeyPath = "$HOME\.ssh\id_ed25519"

$RemoteUpload = "/var/www/frontend-staging/uploads/build.tgz"

$sshExe  = "ssh"
$sshArgs = @("-i", $SshKeyPath, "-p", $SshPort, "-o", "StrictHostKeyChecking=no", "$SshUser@$ServerIP")

# --- Build Phase (Local) ---
Write-Host "Building application..." -ForegroundColor Green
corepack enable | Out-Null
corepack prepare yarn@4.4.1 --activate | Out-Null
yarn -v
yarn install --immutable
yarn build

# --- Package for Deployment ---
Write-Host "Packaging application..." -ForegroundColor Green
if (Test-Path build.tgz) { Remove-Item build.tgz -Force }

# Write ecosystem config without BOM
$ecosystemContent = @'
module.exports = {
  apps: [
    {
      name: 'frontend-staging',
      cwd: '/var/www/frontend-staging/current',
      script: 'npx',
      args: 'serve -s -l tcp://0.0.0.0:3000 dist',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        HOST: '0.0.0.0'
      }
    }
  ]
}
'@
[System.IO.File]::WriteAllText("$PSScriptRoot\ecosystem.config.cjs", $ecosystemContent, [System.Text.UTF8Encoding]::new($false))

# Write .yarnrc.yml without BOM
[System.IO.File]::WriteAllText("$PSScriptRoot\.yarnrc.yml", "nodeLinker: node-modules`n", [System.Text.UTF8Encoding]::new($false))

# Package files for deployment
tar -czf build.tgz `
  ecosystem.config.cjs `
  .yarnrc.yml `
  package.json `
  yarn.lock `
  dist

# --- Upload to Server ---
Write-Host "Uploading to server..." -ForegroundColor Green
# Ensure upload directory exists
& $sshExe @sshArgs "mkdir -p /var/www/frontend-staging/uploads"
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- Deploy on Server ---
Write-Host "Deploying on server..." -ForegroundColor Green

# Inline remote bash script (no deploy-remote.sh file needed)
$remoteScript = @'
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting FRONTEND STAGING deploy on $(hostname) at $(date -Is)"

REL=/var/www/frontend-staging/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $REL"
mkdir -p "$REL"

echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/frontend-staging/uploads/build.tgz -C "$REL"

echo "[REMOTE] Updating current symlink"
rm -f /var/www/frontend-staging/current
ln -s "$REL" /var/www/frontend-staging/current
cd /var/www/frontend-staging/current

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

# Copy dist to nginx static directory
echo "[REMOTE] Syncing dist to nginx static root"
mkdir -p /var/www/frontend-staging-static
rsync -a --delete dist/ /var/www/frontend-staging-static/
echo "[REMOTE] Static files updated"

# Restart frontend PM2 process
echo "[REMOTE] Restarting frontend-staging PM2 process"
pm2 delete frontend-staging >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs
pm2 save

echo "[REMOTE] Waiting 3 seconds for process to start..."
sleep 3

echo "[REMOTE] PM2 status:"
pm2 status || true

echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/frontend-staging/releases
release_count=$(ls -1 | wc -l)
if [ "$release_count" -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] Removed $((release_count - 15)) old releases"
fi

echo "[REMOTE] Frontend STAGING deploy finished successfully at $(date -Is)"
'@

$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
$remoteScriptLF = $remoteScript -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($tempScript, $remoteScriptLF, [System.Text.UTF8Encoding]::new($false))

scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy-frontend-staging.sh"
& $sshExe @sshArgs "chmod +x /tmp/deploy-frontend-staging.sh && /tmp/deploy-frontend-staging.sh"
Remove-Item $tempScript -Force

Write-Host "Deployment completed successfully!" -ForegroundColor Green
