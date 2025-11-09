# --- Configuration ---
$ServerIP    = "102.218.213.61"           # WireGuard IP of the server
$SshUser     = "deployer"
$SshPort     = 22                   # or your SSH port over WG
$SshKeyPath  = "$HOME\.ssh\id_ed25519"  # path to your private key

$RemoteUpload = "/var/www/frontend-staging/uploads/build.tgz"
$RemoteBase   = "/var/www/frontend-staging"

# --- Build Phase (Local) ---
Write-Host "Building application..." -ForegroundColor Green
corepack enable | Out-Null
corepack prepare yarn@4.10.3 --activate | Out-Null
yarn -v
yarn install --immutable
yarn build

# --- Package for Deployment ---
Write-Host "Packaging application..." -ForegroundColor Green
if (Test-Path build.tgz) { Remove-Item build.tgz -Force }

# Package only the built files for nginx serving
tar -czf build.tgz dist

# --- Upload to Server ---
Write-Host "Uploading to server..." -ForegroundColor Green
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- Deploy on Server ---
Write-Host "Deploying on server..." -ForegroundColor Green

# Create a deployment script file with Unix line endings
$deployScript = @'
#!/bin/bash
rel=/var/www/frontend-staging/releases/$(date +%Y%m%d%H%M%S)
mkdir -p $rel
echo '[REMOTE] Extracting build to '$rel
tar xzf /var/www/frontend-staging/uploads/build.tgz -C $rel
echo '[REMOTE] Updating nginx document root'
sudo mkdir -p $DOC_ROOT_BASE
sudo ln -sfn $rel/dist $DOC_ROOT
echo '[REMOTE] Testing nginx configuration'
sudo nginx -t
echo '[REMOTE] Reloading nginx'
sudo systemctl reload nginx
echo '[REMOTE] Cleaning up old releases (keeping last 15)'
cd /var/www/frontend-staging/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo '[REMOTE] ✅ Removed '$((release_count - 15))' old releases'
else
  echo '[REMOTE] ℹ️  Only '$release_count' releases, no cleanup needed'
fi
echo '[REMOTE] Deployment completed successfully!'
echo '[REMOTE] Frontend available at: http://'$(hostname -I | awk '{print $1}')
'@

# Write to temp file and convert to Unix line endings
$tempScript = "deploy-temp.sh"
$deployScript | Out-File -FilePath $tempScript -Encoding UTF8 -NoNewline
# Convert CRLF to LF
(Get-Content $tempScript -Raw) -replace "`r`n", "`n" | Set-Content $tempScript -NoNewline

# Upload and execute the script
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy.sh"
# Also upload nginx config and install it server-side (render locally to avoid quoting issues)
$certPath = $env:SSL_CERT_PATH; if ([string]::IsNullOrWhiteSpace($certPath)) { $certPath = "/etc/ssl/today-ww.net/fullchain.crt" }
$keyPath  = $env:SSL_KEY_PATH;  if ([string]::IsNullOrWhiteSpace($keyPath))  { $keyPath  = "/etc/ssl/today-ww.net/today-ww.net.key" }
$serverName = $env:SERVER_NAME; if ([string]::IsNullOrWhiteSpace($serverName)) { $serverName = "nedaccess.today-ww.net" }
$docRootBase = $env:DOC_ROOT_BASE; if ([string]::IsNullOrWhiteSpace($docRootBase)) { $docRootBase = "/var/www/nedaccess.today-ww.net" }
$docRoot = "$docRootBase/dist"
$tmpl = Get-Content -Raw -Path "nginx-frontend.conf"
$rendered = $tmpl.Replace("__SSL_CERT__", $certPath).Replace("__SSL_KEY__", $keyPath).Replace("__SERVER_NAME__", $serverName).Replace("__DOC_ROOT__", $docRoot)
$rendered | Out-File -FilePath "nginx-frontend.rendered.conf" -Encoding ASCII -NoNewline
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no nginx-frontend.rendered.conf "$SshUser@$ServerIP`:/tmp/frontend.conf"
ssh -i $SshKeyPath -p $SshPort -o StrictHostKeyChecking=no "$SshUser@$ServerIP" "sudo install -m 644 /tmp/frontend.conf /etc/nginx/conf.d/frontend-staging.conf; sudo rm -f $'/etc/nginx/conf.d/frontend-staging.conf\r' || true; sudo rm -f /etc/nginx/conf.d/nedaccess-frontend.conf || true; sudo rm -f /etc/nginx/sites-enabled/frontend-staging || true; sudo rm -f /etc/nginx/sites-enabled/verify.today-ww.net || true; sudo rm -f /var/www/verify.today-ww.net/index.html || true; chmod +x /tmp/deploy.sh; DOC_ROOT_BASE='${docRootBase}' DOC_ROOT='${docRoot}' bash /tmp/deploy.sh"

# Clean up temp file
Remove-Item $tempScript -Force

Write-Host "Deployment completed successfully!" -ForegroundColor Green
