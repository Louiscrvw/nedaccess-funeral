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

# Create production-ready PM2 configuration for static site serving
$productionEcosystemConfig = @"
module.exports = {
  apps: [
    {
      name: 'frontend-staging',
      cwd: '/var/www/frontend-staging/current',
      script: 'npx',
      args: 'serve -s -l tcp://127.0.0.1:3000 dist',
      env: { 
        NODE_ENV: 'production', 
        PORT: '3000',
        HOST: '127.0.0.1'  // Localhost only - nginx will proxy
      }
    }
  ]
}
"@
$productionEcosystemConfig | Out-File -FilePath "ecosystem.config.cjs" -Encoding UTF8

# Create .yarnrc.yml to ensure node_modules (not PnP)
$yarnrcConfig = @"
nodeLinker: node-modules
"@
$yarnrcConfig | Out-File -FilePath ".yarnrc.yml" -Encoding UTF8

# Package files for deployment
tar -czf build.tgz `
  ecosystem.config.cjs `
  .yarnrc.yml `
  package.json yarn.lock `
  tsconfig.json tsconfig.app.json tsconfig.node.json `
  vite.config.ts `
  dist `                    # Your built application
  .env                      # Environment variables

# --- Upload to Server ---
Write-Host "Uploading to server..." -ForegroundColor Green
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- Deploy on Server ---
Write-Host "Deploying on server..." -ForegroundColor Green

# Upload and execute deployment script (render doc root and server name via env)
$serverName = $env:SERVER_NAME; if ([string]::IsNullOrWhiteSpace($serverName)) { $serverName = "nedaccess.today-ww.net" }
$docRootBase = $env:DOC_ROOT_BASE; if ([string]::IsNullOrWhiteSpace($docRootBase)) { $docRootBase = "/var/www/nedaccess.today-ww.net" }
$docRoot = Join-Path $docRootBase "dist"
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no "deploy-remote.sh" "$SshUser@$ServerIP`:/tmp/deploy.sh"
ssh -i $SshKeyPath -p $SshPort -o StrictHostKeyChecking=no "$SshUser@$ServerIP" "chmod +x /tmp/deploy.sh && sed -i 's/\r$//' /tmp/deploy.sh && SERVER_NAME='${serverName}' DOC_ROOT_BASE='${docRootBase}' DOC_ROOT='${docRoot}' /tmp/deploy.sh"

Write-Host "Deployment completed successfully!" -ForegroundColor Green