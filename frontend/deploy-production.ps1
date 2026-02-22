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

# Upload and execute deployment script
$serverName = "nedaccess.today.com.na"
$docRootBase = "/var/www/nedaccess.today.com.na"
$docRoot = "$docRootBase/frontend/dist"
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no "deploy-remote-production.sh" "$SshUser@$ServerIP`:/tmp/deploy.sh"
ssh -i $SshKeyPath -p $SshPort -o StrictHostKeyChecking=no "$SshUser@$ServerIP" "chmod +x /tmp/deploy.sh && sed -i 's/\r$//' /tmp/deploy.sh && SERVER_NAME='${serverName}' DOC_ROOT_BASE='${docRootBase}' DOC_ROOT='${docRoot}' /tmp/deploy.sh"

Write-Host "PRODUCTION deployment completed successfully!" -ForegroundColor Green

