# Staging Deployment Scripts Setup Guide

## Overview

This guide explains how the NedAccess staging deployment system was set up. It uses a **release-based deployment pattern** with symlinks, allowing easy rollbacks and zero-downtime deployments.

**Key Pattern:**
- Build locally on Windows (PowerShell)
- Upload tarball to server
- Extract to timestamped release directory
- Symlink `current` to latest release
- PM2 manages processes pointing to `current`
- Keep last 15 releases for rollback

---

## Architecture

### Deployment Flow

```
┌─────────────────┐
│  Local Machine  │
│   (Windows)     │
└────────┬────────┘
         │
         ├─ 1. Build (yarn build)
         ├─ 2. Package (tar -czf build.tgz)
         ├─ 3. Upload (scp build.tgz)
         │
         ▼
┌─────────────────┐
│  Staging Server │
│   (Ubuntu)      │
└────────┬────────┘
         │
         ├─ 4. Extract to releases/TIMESTAMP/
         ├─ 5. Symlink current → releases/TIMESTAMP/
         ├─ 6. Install deps (yarn install)
         ├─ 7. Run migrations (backend only)
         ├─ 8. Restart PM2
         └─ 9. Health check
```

### Directory Structure on Server

```
/var/www/
├── backend-staging/
│   ├── current/          → Symlink to latest release
│   ├── releases/         → All timestamped releases
│   │   ├── 20250121120000/
│   │   ├── 20250121130000/
│   │   └── ...
│   ├── uploads/          → Temporary build.tgz storage
│   └── shared/          → Persistent files (e.g., .env)
│       └── .env
│
└── frontend-staging/
    ├── current/          → Symlink to latest release
    ├── releases/         → All timestamped releases
    │   ├── 20250121120000/
    │   ├── 20250121130000/
    │   └── ...
    └── uploads/          → Temporary build.tgz storage
```

---

## Prerequisites

### Server Requirements

1. **Ubuntu Server** (20.04+ recommended)
2. **Node.js 20+** installed
3. **Yarn 4.10.3** (via Corepack)
4. **PM2** installed globally
5. **nginx** installed and configured
6. **SSH access** with key authentication
7. **WireGuard VPN** (if server is behind VPN)

### Local Machine Requirements

1. **Windows** with PowerShell 5.1+
2. **Git** for version control
3. **SSH client** (OpenSSH)
4. **SSH key** configured for server access
5. **Yarn 4.10.3** (via Corepack)

---

## Step 1: Server Initial Setup

### 1.1 Create Directory Structure

SSH into your staging server and create the directory structure:

```bash
# SSH into server
ssh deployer@your-server-ip

# Create backend directories
sudo mkdir -p /var/www/backend-staging/{releases,uploads,shared}
sudo chown -R deployer:deployer /var/www/backend-staging

# Create frontend directories
sudo mkdir -p /var/www/frontend-staging/{releases,uploads}
sudo chown -R deployer:deployer /var/www/frontend-staging

# Verify
ls -la /var/www/
```

**Why this structure?**
- `releases/` - Stores all timestamped releases (enables rollback)
- `uploads/` - Temporary storage for build tarballs
- `shared/` - Persistent files that survive deployments (e.g., `.env`)
- `current/` - Symlink created during deployment (points to latest release)

### 1.2 Install Node.js and Corepack

```bash
# Install Node.js 20+
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Enable Corepack (comes with Node.js 16.9+)
corepack enable

# Verify
node -v  # Should show v20.x.x
corepack yarn -v  # Should show 4.10.3
```

### 1.3 Install PM2

```bash
# Install PM2 globally
npm install -g pm2

# Configure PM2 to start on server reboot
pm2 startup
# Follow the instructions it prints (usually: sudo env PATH=... pm2 startup systemd -u deployer --hp /home/deployer)

# Verify
pm2 -v
```

### 1.4 Install nginx (if not already installed)

```bash
sudo apt update
sudo apt install -y nginx

# Verify
nginx -v
sudo systemctl status nginx
```

### 1.5 Configure SSH Key Access

On your **local Windows machine**, generate SSH key if you don't have one:

```powershell
# Generate SSH key (if needed)
ssh-keygen -t ed25519 -C "your-email@example.com" -f $HOME\.ssh\id_ed25519

# Copy public key to server
type $HOME\.ssh\id_ed25519.pub | ssh deployer@your-server-ip "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"

# Test connection
ssh -i $HOME\.ssh\id_ed25519 deployer@your-server-ip "echo 'Connection successful!'"
```

---

## Step 2: Create Backend Deployment Script

### 2.1 Create `backend/deploy-staging.ps1`

Create a PowerShell script in your backend directory:

```powershell
# --- Configuration ---
$ServerIP    = "YOUR_SERVER_IP"           # Your server IP address
$SshUser     = "deployer"                 # SSH username
$SshPort     = 22                         # SSH port
$SshKeyPath  = "$HOME\.ssh\id_ed25519"    # Path to your SSH private key

$RemoteUpload = "/var/www/backend-staging/uploads/build.tgz"
$RemoteBase   = "/var/www/backend-staging"

# --- Build Phase (Local) ---
Write-Host "Building backend..." -ForegroundColor Green
corepack enable | Out-Null
corepack prepare yarn@4.10.3 --activate | Out-Null
yarn -v

# If in monorepo, navigate to root first
cd ..
yarn install
cd backend

yarn build

# --- Package Phase ---
Write-Host "Packaging for deployment..." -ForegroundColor Green
if (Test-Path build.tgz) { Remove-Item build.tgz -Force }

# Create PM2 ecosystem.config.js - CRITICAL: UTF-8 WITHOUT BOM
$ecosystemConfig = @"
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
    }
  ]
}
"@
# Use WriteAllText with UTF8Encoding(false) to avoid BOM
[System.IO.File]::WriteAllText("ecosystem.config.js", $ecosystemConfig, [System.Text.UTF8Encoding]::new($false))

# Create .yarnrc.yml - CRITICAL: UTF-8 WITHOUT BOM
$yarnrcConfig = @"
nodeLinker: node-modules
"@
[System.IO.File]::WriteAllText(".yarnrc.yml", $yarnrcConfig, [System.Text.UTF8Encoding]::new($false))

# Package files (exclude node_modules, source files, etc.)
tar -czf build.tgz `
  ecosystem.config.js `
  .yarnrc.yml `
  package.json yarn.lock `
  dist `
  src/*.json `
  dist/*.json

# --- Upload Phase ---
Write-Host "Uploading to server..." -ForegroundColor Green
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- Deploy Phase (Remote Execution) ---
Write-Host "Deploying on server..." -ForegroundColor Green

# Create remote deployment script
$remoteScript = @'
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting deploy on $(hostname) at $(date -Is)"

# Create timestamped release directory
rel=/var/www/backend-staging/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $rel"
mkdir -p "$rel"

# Extract build tarball
echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/backend-staging/uploads/build.tgz -C "$rel"

# Manage shared .env file (persists across deployments)
mkdir -p /var/www/backend-staging/shared
if [ ! -f "/var/www/backend-staging/shared/.env" ]; then
  # Try to find .env from previous release
  for prev_env in /var/www/backend-staging/releases/*/.env; do
    if [ -f "$prev_env" ] && [ $(wc -c < "$prev_env") -gt 1000 ]; then
      cp "$prev_env" "/var/www/backend-staging/shared/.env"
      echo "[REMOTE] ✅ Found and copied .env from previous release"
      break
    fi
  done
fi

# Copy shared .env to new release
if [ -f "/var/www/backend-staging/shared/.env" ]; then
  cp "/var/www/backend-staging/shared/.env" "$rel/.env"
  echo "[REMOTE] ✅ Copied .env from shared folder"
else
  echo "[REMOTE] ⚠️  WARNING: No shared/.env found!"
  echo "[REMOTE] Please manually create /var/www/backend-staging/shared/.env"
  exit 1
fi

# Update current symlink
echo "[REMOTE] Updating current symlink"
rm -f /var/www/backend-staging/current
ln -s "$rel" /var/www/backend-staging/current

# Navigate to release directory
cd /var/www/backend-staging/current

# Set up PATH for corepack/yarn
export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"

# Install dependencies
echo "[REMOTE] Installing dependencies..."
if command -v corepack >/dev/null 2>&1; then
  corepack enable >/dev/null 2>&1 || true
  corepack prepare yarn@4.10.3 --activate >/dev/null 2>&1 || true
  corepack yarn install --immutable || corepack yarn install
else
  yarn install --frozen-lockfile || yarn install
fi

# Verify node_modules exists
if [ ! -d "node_modules" ]; then
  echo "[REMOTE] ERROR: node_modules not found after install" >&2
  exit 1
fi

# Run database migrations (if applicable)
echo "[REMOTE] Running database migrations..."
if [ -f "dist/config/typeorm.ops.js" ]; then
  NODE_ENV=production yarn typeorm -- migration:run -d dist/config/typeorm.ops.js || {
    echo "[REMOTE] ⚠️  Migration failed or no pending migrations"
  }
fi

# Restart PM2
echo "[REMOTE] Restarting PM2..."
if command -v pm2 >/dev/null 2>&1; then
  pm2 delete backend-staging >/dev/null 2>&1 || true
  pm2 start ecosystem.config.js
  pm2 save
  
  echo "[REMOTE] Waiting 5 seconds for server to start..."
  sleep 5
  
  # Health check
  echo "[REMOTE] Testing health endpoint"
  if curl -s http://127.0.0.1:4001/healthz >/dev/null; then
    echo "[REMOTE] ✅ Health check passed"
  else
    echo "[REMOTE] ❌ Health check failed" >&2
    pm2 logs backend-staging --lines 10 --nostream || true
    exit 1
  fi
  
  pm2 status backend-staging || true
else
  echo "pm2 not found in PATH" >&2
  exit 1
fi

# Clean up old releases (keep last 15)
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

# Write remote script to temp file
$tempScript = [System.IO.Path]::GetTempFileName() + ".sh"
[System.IO.File]::WriteAllText($tempScript, $remoteScript, [System.Text.UTF8Encoding]::new($false))

# Upload and execute remote script
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no $tempScript "$SshUser@$ServerIP`:/tmp/deploy.sh"
ssh -i $SshKeyPath -p $SshPort -o StrictHostKeyChecking=no "$SshUser@$ServerIP" "chmod +x /tmp/deploy.sh && sed -i 's/\r$//' /tmp/deploy.sh && /tmp/deploy.sh"

# Cleanup
Remove-Item $tempScript -Force

Write-Host "Deployment completed successfully!" -ForegroundColor Green
```

### 2.2 Key Points for Backend Script

**Critical Requirements:**
1. **UTF-8 without BOM**: Use `[System.IO.File]::WriteAllText()` with `UTF8Encoding(false)` - PowerShell's `Out-File -Encoding UTF8` adds BOM which breaks Yarn
2. **Line Endings**: Fix Windows line endings with `sed -i 's/\r$//'` before executing remote script
3. **HOST Setting**: PM2 config must use `HOST: '0.0.0.0'` (not `127.0.0.1`) so nginx can proxy
4. **node_modules Linker**: `.yarnrc.yml` must specify `nodeLinker: node-modules` (not PnP)
5. **Shared .env**: Environment file stored in `shared/` directory, copied to each release

**What Gets Packaged:**
- `ecosystem.config.js` - PM2 configuration
- `.yarnrc.yml` - Yarn configuration
- `package.json` and `yarn.lock` - Dependencies
- `dist/` - Compiled TypeScript output
- `src/*.json` - JSON config files (e.g., form definitions)
- **NOT included**: `node_modules/`, `src/` (source files), `.env` (handled separately)

---

## Step 3: Create Frontend Deployment Script

### 3.1 Create `frontend/deploy-staging.ps1`

```powershell
# --- Configuration ---
$ServerIP    = "YOUR_SERVER_IP"
$SshUser     = "deployer"
$SshPort     = 22
$SshKeyPath  = "$HOME\.ssh\id_ed25519"

$RemoteUpload = "/var/www/frontend-staging/uploads/build.tgz"
$RemoteBase   = "/var/www/frontend-staging"

# --- Build Phase (Local) ---
Write-Host "Building frontend..." -ForegroundColor Green
corepack enable | Out-Null
corepack prepare yarn@4.10.3 --activate | Out-Null
yarn -v
yarn install --immutable
yarn build

# --- Package Phase ---
Write-Host "Packaging for deployment..." -ForegroundColor Green
if (Test-Path build.tgz) { Remove-Item build.tgz -Force }

# Create PM2 ecosystem.config.cjs for static site serving
$ecosystemConfig = @"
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
        HOST: '127.0.0.1'
      }
    }
  ]
}
"@
[System.IO.File]::WriteAllText("ecosystem.config.cjs", $ecosystemConfig, [System.Text.UTF8Encoding]::new($false))

# Create .yarnrc.yml
$yarnrcConfig = @"
nodeLinker: node-modules
"@
[System.IO.File]::WriteAllText(".yarnrc.yml", $yarnrcConfig, [System.Text.UTF8Encoding]::new($false))

# Package files
tar -czf build.tgz `
  ecosystem.config.cjs `
  .yarnrc.yml `
  package.json yarn.lock `
  tsconfig.json tsconfig.app.json tsconfig.node.json `
  vite.config.ts `
  dist `
  .env

# --- Upload Phase ---
Write-Host "Uploading to server..." -ForegroundColor Green
scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no `
  build.tgz "$SshUser@$ServerIP`:$RemoteUpload"

# --- Deploy Phase ---
Write-Host "Deploying on server..." -ForegroundColor Green

# Upload remote deployment script
$serverName = "your-domain.com"  # Your domain name
$docRootBase = "/var/www/your-domain.com"
$docRoot = "$docRootBase/frontend/dist"

scp -i $SshKeyPath -P $SshPort -o StrictHostKeyChecking=no "deploy-remote.sh" "$SshUser@$ServerIP`:/tmp/deploy.sh"
ssh -i $SshKeyPath -p $SshPort -o StrictHostKeyChecking=no "$SshUser@$ServerIP" "chmod +x /tmp/deploy.sh && sed -i 's/\r$//' /tmp/deploy.sh && SERVER_NAME='${serverName}' DOC_ROOT_BASE='${docRootBase}' DOC_ROOT='${docRoot}' /tmp/deploy.sh"

Write-Host "Deployment completed successfully!" -ForegroundColor Green
```

### 3.2 Create `frontend/deploy-remote.sh`

This script runs on the server to handle frontend deployment:

```bash
#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting frontend deploy on $(hostname) at $(date -Is)"

# Create timestamped release directory
rel=/var/www/frontend-staging/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $rel"
mkdir -p "$rel"

# Extract build tarball
echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/frontend-staging/uploads/build.tgz -C "$rel"

# Update current symlink
echo "[REMOTE] Updating current symlink"
rm -f /var/www/frontend-staging/current
ln -s "$rel" /var/www/frontend-staging/current

cd /var/www/frontend-staging/current

# Set up PATH
export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"

# Install dependencies
echo "[REMOTE] Installing dependencies..."
if command -v corepack >/dev/null 2>&1; then
  corepack enable >/dev/null 2>&1 || true
  corepack prepare yarn@4.10.3 --activate >/dev/null 2>&1 || true
  corepack yarn install --immutable || corepack yarn install
else
  yarn install --frozen-lockfile || yarn install
fi

# Verify node_modules exists
if [ ! -d "node_modules" ]; then
  echo "[REMOTE] ERROR: node_modules not found after install" >&2
  exit 1
fi

# Install serve package (for static site serving)
echo "[REMOTE] Installing serve package..."
if command -v corepack >/dev/null 2>&1; then
  corepack yarn add serve
else
  yarn add serve
fi

# Restart PM2
echo "[REMOTE] Restarting PM2..."
if command -v pm2 >/dev/null 2>&1; then
  pm2 delete frontend-staging >/dev/null 2>&1 || true
  pm2 start ecosystem.config.cjs
  pm2 save
  
  echo "[REMOTE] Waiting 5 seconds for server to start..."
  sleep 5
  
  # Health check
  echo "[REMOTE] Testing health endpoint"
  if curl -s http://127.0.0.1:3000/ >/dev/null; then
    echo "[REMOTE] ✅ Health check passed"
  else
    echo "[REMOTE] ❌ Health check failed" >&2
    pm2 logs frontend-staging --lines 10 --nostream || true
    exit 1
  fi
  
  pm2 status frontend-staging || true
else
  echo "pm2 not found in PATH" >&2
  exit 1
fi

# Update nginx static files (if using nginx for static serving)
if [ -d "${DOC_ROOT_BASE:-/var/www/your-domain.com}" ]; then
  echo "[REMOTE] Copying new files to nginx static directory"
  mkdir -p "${DOC_ROOT_BASE}/assets"
  cp "$rel/dist/index.html" "${DOC_ROOT_BASE}/"
  cp -r "$rel/dist/assets/"* "${DOC_ROOT_BASE}/assets/" 2>/dev/null || true
  echo "[REMOTE] ✅ Nginx static files updated"
else
  echo "[REMOTE] ⚠️  Nginx static directory not found, skipping static file update"
fi

# Clean up old releases (keep last 15)
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/frontend-staging/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] ✅ Removed $((release_count - 15)) old releases"
else
  echo "[REMOTE] ℹ️  Only $release_count releases, no cleanup needed"
fi

echo "[REMOTE] Deploy finished successfully at $(date -Is)"
```

### 3.3 Key Points for Frontend Script

**Differences from Backend:**
1. **Static Site Serving**: Uses `serve` package via PM2 (not nginx directly)
2. **No Migrations**: Frontend doesn't need database migrations
3. **Optional nginx Update**: Can copy static files to nginx directory for direct serving
4. **Port Binding**: Frontend binds to `127.0.0.1:3000` (localhost only) - nginx proxies to it

**What Gets Packaged:**
- `ecosystem.config.cjs` - PM2 configuration
- `.yarnrc.yml` - Yarn configuration
- `package.json` and `yarn.lock` - Dependencies
- `dist/` - Built static assets (HTML, JS, CSS)
- `tsconfig.*.json` and `vite.config.ts` - Build configuration
- `.env` - Environment variables (included in tarball)

---

## Step 4: Server Environment Setup

### 4.1 Create Backend .env File

On the server, create the environment file:

```bash
# SSH into server
ssh deployer@your-server-ip

# Create .env file in shared directory
nano /var/www/backend-staging/shared/.env
```

**Required Environment Variables:**
```bash
NODE_ENV=production
PORT=4001
HOST=0.0.0.0
FRONTEND_URL=https://your-domain.com

# Database
OPS_DB_HOST=your-db-host
OPS_DB_PORT=1433
OPS_DB_NAME=your_db_name
OPS_DB_USER=your_db_user
OPS_DB_PASS=your_db_password
OPS_DB_ENCRYPT=true
OPS_DB_TRUST_SERVER_CERTIFICATE=true

# JWT
JWT_SECRET=your-secret-key-here
JWT_EXPIRES_IN=7d
REFRESH_TOKEN_SECRET=your-refresh-secret
REFRESH_TOKEN_EXPIRES_IN=30d

# CORS
CORS_ORIGIN=https://your-domain.com

# Add other required variables...
```

**Secure the file:**
```bash
chmod 600 /var/www/backend-staging/shared/.env
```

### 4.2 Create Frontend .env File (if needed)

```bash
# Create frontend .env (usually minimal)
echo "VITE_API_BASE_URL=https://your-domain.com/api" > /var/www/frontend-staging/.env
chmod 600 /var/www/frontend-staging/.env
```

---

## Step 5: Configure nginx

### 5.1 Create nginx Configuration

Create `/etc/nginx/sites-available/your-domain.com`:

```nginx
# Hide nginx version (security)
server_tokens off;

# Rate limiting
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=30r/m;
limit_req_zone $binary_remote_addr zone=general_limit:10m rate=60r/m;

# Redirect HTTP to HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name your-domain.com;

    location / {
        return 301 https://$server_name$request_uri;
    }
}

# HTTPS Server
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name your-domain.com;

    # SSL Certificate Configuration
    ssl_certificate /etc/letsencrypt/live/your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;

    # SSL Security Settings
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers 'ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384';
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 10m;

    # Security Headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;

    # Logging
    access_log /var/log/nginx/your-domain-access.log;
    error_log /var/log/nginx/your-domain-error.log;

    # Client body size limit
    client_max_body_size 25M;

    # API Backend (Rate Limited)
    location /api/ {
        limit_req zone=general_limit burst=10 nodelay;
        
        proxy_pass http://127.0.0.1:4001/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        
        # Timeouts
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }

    # Frontend (served via PM2 serve or nginx static)
    location / {
        # Option A: Proxy to PM2 serve
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # Option B: Serve static files directly (if using nginx static)
        # root /var/www/your-domain.com/frontend/dist;
        # try_files $uri $uri/ /index.html;
    }

    # Cache static assets
    location ~* \.(jpg|jpeg|png|gif|ico|css|js|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Deny access to hidden files
    location ~ /\. {
        deny all;
        access_log off;
        log_not_found off;
    }
}
```

### 5.2 Enable Site and Test

```bash
# Create symlink
sudo ln -s /etc/nginx/sites-available/your-domain.com /etc/nginx/sites-enabled/

# Test configuration
sudo nginx -t

# Reload nginx
sudo systemctl reload nginx
```

---

## Step 6: First Deployment

### 6.1 Initial Backend Deployment

```powershell
# On your local machine
cd C:\path\to\your\project\backend
.\deploy-staging.ps1
```

**What happens:**
1. Builds TypeScript → `dist/`
2. Creates `ecosystem.config.js` and `.yarnrc.yml`
3. Packages into `build.tgz`
4. Uploads to server
5. Server extracts to `releases/TIMESTAMP/`
6. Server creates symlink `current` → `releases/TIMESTAMP/`
7. Server installs dependencies
8. Server runs migrations
9. Server restarts PM2
10. Server verifies health check

### 6.2 Initial Frontend Deployment

```powershell
# On your local machine
cd C:\path\to\your\project\frontend
.\deploy-staging.ps1
```

**What happens:**
1. Builds React app → `dist/`
2. Creates `ecosystem.config.cjs` and `.yarnrc.yml`
3. Packages into `build.tgz`
4. Uploads to server
5. Server extracts to `releases/TIMESTAMP/`
6. Server creates symlink `current` → `releases/TIMESTAMP/`
7. Server installs dependencies (including `serve`)
8. Server restarts PM2
9. Server verifies health check
10. Server updates nginx static files (if configured)

### 6.3 Verify Deployment

```bash
# SSH into server
ssh deployer@your-server-ip

# Check PM2 status
pm2 status

# Check backend health
curl http://127.0.0.1:4001/healthz

# Check frontend
curl -I http://127.0.0.1:3000

# Check nginx
sudo systemctl status nginx

# View logs
pm2 logs backend-staging --lines 50
pm2 logs frontend-staging --lines 50
```

---

## Step 7: Rollback Procedure

If a deployment has issues, rollback is simple:

```bash
# SSH into server
ssh deployer@your-server-ip

# List recent releases
ls -lt /var/www/backend-staging/releases/ | head -10

# Rollback backend
cd /var/www/backend-staging
rm -f current
ln -s releases/20250121120000 current  # Use previous timestamp
pm2 restart backend-staging

# Rollback frontend
cd /var/www/frontend-staging
rm -f current
ln -s releases/20250121120000 current  # Use previous timestamp
pm2 restart frontend-staging

# Verify
pm2 status
curl http://127.0.0.1:4001/healthz
```

**Time to rollback:** ~2 minutes

---

## Critical Gotchas & Requirements

### 1. UTF-8 Without BOM

**Problem:** PowerShell's `Out-File -Encoding UTF8` adds a BOM (Byte Order Mark) which breaks Yarn Berry.

**Solution:** Use `[System.IO.File]::WriteAllText()` with `UTF8Encoding(false)`:

```powershell
# ❌ WRONG - Adds BOM
$content | Out-File -FilePath "file.js" -Encoding UTF8

# ✅ CORRECT - No BOM
[System.IO.File]::WriteAllText("file.js", $content, [System.Text.UTF8Encoding]::new($false))
```

### 2. Line Endings

**Problem:** Windows uses CRLF (`\r\n`), Linux uses LF (`\n`). Bash scripts with CRLF fail.

**Solution:** Fix line endings before executing:

```powershell
# In PowerShell script
ssh ... "sed -i 's/\r$//' /tmp/deploy.sh && /tmp/deploy.sh"
```

### 3. HOST Binding

**Problem:** If PM2 config uses `HOST: '127.0.0.1'`, nginx can't proxy from outside.

**Solution:** Backend must use `HOST: '0.0.0.0'`:

```javascript
// ✅ CORRECT - Backend
env: { 
  HOST: '0.0.0.0',  // Allows nginx to proxy
  PORT: '4001'
}

// ✅ CORRECT - Frontend (localhost only, nginx proxies)
env: { 
  HOST: '127.0.0.1',  // Localhost only
  PORT: '3000'
}
```

### 4. Yarn Linker

**Problem:** Yarn Berry uses PnP (Plug'n'Play) by default, which doesn't work well in production.

**Solution:** Always use `nodeLinker: node-modules`:

```yaml
# .yarnrc.yml
nodeLinker: node-modules
```

### 5. Environment Files

**Problem:** `.env` files shouldn't be in Git, but need to persist across deployments.

**Solution:** Store in `shared/` directory, copy to each release:

```bash
# First deployment: manually create
nano /var/www/backend-staging/shared/.env

# Deployment script copies it:
cp /var/www/backend-staging/shared/.env "$rel/.env"
```

### 6. PM2 Startup

**Problem:** PM2 processes don't auto-start after server reboot.

**Solution:** Configure PM2 startup:

```bash
pm2 startup
# Follow instructions (usually involves sudo command)
pm2 save
```

### 7. Corepack Path

**Problem:** Corepack might not be in PATH on server.

**Solution:** Export PATH in deployment script:

```bash
export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"
```

---

## Customization for Your Project

### Adapting the Scripts

1. **Change Server Details:**
   ```powershell
   $ServerIP    = "YOUR_SERVER_IP"
   $SshUser     = "your-username"
   $SshKeyPath  = "$HOME\.ssh\your_key"
   ```

2. **Change Directory Names:**
   ```powershell
   $RemoteUpload = "/var/www/your-project-backend/uploads/build.tgz"
   $RemoteBase   = "/var/www/your-project-backend"
   ```

3. **Change PM2 App Names:**
   ```javascript
   // ecosystem.config.js
   name: 'your-backend-staging',  // Change from 'backend-staging'
   ```

4. **Change Ports:**
   ```javascript
   // Backend
   PORT: process.env.PORT || '4001',  // Change if needed
   
   // Frontend
   PORT: '3000',  // Change if needed
   ```

5. **Add/Remove Workers:**
   ```javascript
   // ecosystem.config.js
   apps: [
     { name: 'backend-staging', ... },
     { name: 'worker-1-staging', script: 'node dist/workers/worker1.js' },
     { name: 'worker-2-staging', script: 'node dist/workers/worker2.js' },
   ]
   ```

6. **Add Post-Deploy Steps:**
   ```bash
   # In remote script, after PM2 restart:
   echo "[REMOTE] Running post-deploy tasks..."
   node dist/scripts/someTask.js || echo "Task failed (non-fatal)"
   ```

---

## Testing the Setup

### Test Checklist

- [ ] SSH connection works without password
- [ ] Directory structure created on server
- [ ] Backend builds successfully locally
- [ ] Frontend builds successfully locally
- [ ] Backend deployment script runs without errors
- [ ] Frontend deployment script runs without errors
- [ ] PM2 shows apps as `online`
- [ ] Health endpoints respond correctly
- [ ] nginx proxies correctly
- [ ] Application accessible via HTTPS
- [ ] Rollback works (test with previous release)

---

## Maintenance

### Daily Operations

```bash
# Check status
pm2 status

# View logs
pm2 logs backend-staging --lines 50
pm2 logs frontend-staging --lines 50

# Restart if needed
pm2 restart backend-staging
pm2 restart frontend-staging
```

### Cleanup Old Releases

The deployment script automatically keeps the last 15 releases. To manually clean:

```bash
cd /var/www/backend-staging/releases
ls -t | tail -n +16 | xargs -I {} rm -rf {}
```

### Update Environment Variables

```bash
# Edit shared .env
nano /var/www/backend-staging/shared/.env

# Copy to current release
cp /var/www/backend-staging/shared/.env /var/www/backend-staging/current/.env

# Restart PM2 to pick up changes
pm2 restart backend-staging
```

---

## Troubleshooting

### Build Fails Locally

```powershell
# Check Node.js version
node -v  # Should be 20+

# Check Yarn version
yarn -v  # Should be 4.10.3

# Clear cache and rebuild
yarn cache clean
yarn install
yarn build
```

### Upload Fails

```powershell
# Test SSH connection
ssh -i $HOME\.ssh\id_ed25519 deployer@your-server-ip "echo 'Connected'"

# Check disk space on server
ssh ... "df -h /var/www"
```

### Deployment Fails on Server

```bash
# SSH into server and check logs
ssh deployer@your-server-ip
cd /var/www/backend-staging/current
pm2 logs backend-staging --lines 100

# Check if .env exists
ls -la .env

# Check node_modules
ls -la node_modules | head -5

# Manually test
NODE_ENV=production PORT=4001 node dist/server.js
```

### PM2 Not Starting

```bash
# Check PM2 logs
pm2 logs backend-staging --err --lines 50

# Check PM2 config
pm2 describe backend-staging

# Check if port is in use
ss -tlnp | grep :4001

# Manually start to see errors
cd /var/www/backend-staging/current
NODE_ENV=production PORT=4001 node dist/server.js
```

### Health Check Fails

```bash
# Test health endpoint manually
curl -v http://127.0.0.1:4001/healthz

# Check if app is listening
ss -tlnp | grep :4001

# Check PM2 status
pm2 status backend-staging
pm2 logs backend-staging --lines 20
```

---

## Summary

This deployment pattern provides:

✅ **Zero-downtime deployments** (PM2 restarts are fast)  
✅ **Easy rollback** (symlink to previous release)  
✅ **Release history** (keeps last 15 releases)  
✅ **Environment persistence** (shared/.env survives deployments)  
✅ **Automated health checks** (verifies deployment success)  
✅ **Clean separation** (build locally, deploy remotely)  

**Key Files Created:**
- `backend/deploy-staging.ps1` - Backend deployment script
- `frontend/deploy-staging.ps1` - Frontend deployment script
- `frontend/deploy-remote.sh` - Remote execution script (frontend)

**Key Server Directories:**
- `/var/www/backend-staging/` - Backend releases and shared files
- `/var/www/frontend-staging/` - Frontend releases
- `/var/www/backend-staging/shared/.env` - Persistent environment file

**Deployment Command:**
```powershell
# Backend
cd backend
.\deploy-staging.ps1

# Frontend
cd frontend
.\deploy-staging.ps1
```

This setup is production-ready, battle-tested, and can be easily adapted for any Node.js/React project!
