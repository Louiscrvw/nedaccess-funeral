#!/bin/bash
set -euo pipefail

# Configuration
REPO_DIR="/var/www/nedaccess.today.com.na/source"
BACKEND_DIR="/var/www/nedaccess.today.com.na/backend"
FRONTEND_DIR="/var/www/nedaccess.today.com.na/frontend"
LOG_FILE="/var/log/nedaccess/deploy.log"

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() {
    echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')]${NC} $1" | tee -a "$LOG_FILE"
}

error() {
    echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1" | tee -a "$LOG_FILE"
    exit 1
}

warn() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1" | tee -a "$LOG_FILE"
}

# Check if tag is provided
if [ -z "${1:-}" ]; then
    error "Usage: $0 <git-tag-or-commit>"
fi

TAG="$1"

log "=========================================="
log "Starting Production Deployment"
log "Tag/Commit: $TAG"
log "=========================================="

# Navigate to repository
cd "$REPO_DIR" || error "Failed to navigate to $REPO_DIR"

# Fetch latest from remote
log "Fetching latest from remote..."
git fetch --all --tags || error "Git fetch failed"

# Checkout the specified tag
log "Checking out $TAG..."
git checkout "$TAG" || error "Failed to checkout $TAG"

# Verify it's not ahead of staging (optional check)
# This assumes 'staging' branch represents what's deployed on staging
STAGING_COMMIT=$(git rev-parse origin/staging 2>/dev/null || echo "")
CURRENT_COMMIT=$(git rev-parse HEAD)

if [ -n "$STAGING_COMMIT" ]; then
    # Check if current commit is an ancestor of staging
    if ! git merge-base --is-ancestor "$CURRENT_COMMIT" "origin/staging" 2>/dev/null; then
        warn "Warning: This commit may not be in staging yet. Continue? (y/n)"
        read -r CONTINUE
        if [ "$CONTINUE" != "y" ]; then
            error "Deployment cancelled"
        fi
    fi
fi

# ========================================
# BACKEND DEPLOYMENT
# ========================================
log "Deploying Backend..."

cd "$REPO_DIR/backend" || error "Failed to navigate to backend"

# Enable corepack and install dependencies
log "Installing backend dependencies..."
corepack enable
corepack prepare yarn@4.10.3 --activate
yarn install --immutable || yarn install || error "Backend dependency installation failed"

# Build backend
log "Building backend..."
yarn build || error "Backend build failed"

# Copy built files to production directory
log "Copying backend files..."
rsync -av --delete dist/ "$BACKEND_DIR/dist/" || error "Failed to copy backend dist"
cp package.json yarn.lock "$BACKEND_DIR/" || error "Failed to copy backend package files"
cp -r src/*.json "$BACKEND_DIR/" 2>/dev/null || true

# Copy .env if it doesn't exist
if [ ! -f "$BACKEND_DIR/.env" ]; then
    warn ".env file not found in $BACKEND_DIR - deployment will fail without it!"
fi

# Install production dependencies in backend dir
cd "$BACKEND_DIR" || error "Failed to navigate to backend production directory"
log "Installing backend production dependencies..."

# Create .yarnrc.yml for node-modules
echo "nodeLinker: node-modules" > .yarnrc.yml

corepack yarn install --immutable || corepack yarn install || error "Backend production dependencies failed"

# Run database migrations
log "Running database migrations..."
NODE_ENV=production yarn typeorm migration:run -d dist/config/typeorm.ops.js || {
    warn "Migration failed or no pending migrations"
}

# Sync form dropdown values
log "Syncing form dropdown values..."
node dist/scripts/loadAllProductsAndDropdowns.js || {
    warn "Dropdown sync failed (non-fatal)"
}

# Create PM2 ecosystem config for backend
cat > "$BACKEND_DIR/ecosystem.config.js" << 'EOFPM2'
module.exports = {
  apps: [
    {
      name: 'backend-production',
      cwd: '/var/www/nedaccess.today.com.na/backend',
      script: 'node',
      args: 'dist/server.js',
      env: {
        NODE_ENV: 'production',
        PORT: '4000',
        HOST: '0.0.0.0'
      },
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '500M',
      error_file: '/var/log/nedaccess/backend-error.log',
      out_file: '/var/log/nedaccess/backend-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true
    }
  ]
};
EOFPM2

# Restart backend with PM2
log "Restarting backend..."
pm2 delete backend-production 2>/dev/null || true
pm2 start ecosystem.config.js
pm2 save

# Wait for backend to start
log "Waiting for backend to start..."
sleep 5

# Health check
if curl -s http://127.0.0.1:4000/healthz >/dev/null; then
    log "✓ Backend health check passed"
else
    error "Backend health check failed"
fi

# ========================================
# FRONTEND DEPLOYMENT
# ========================================
log "Deploying Frontend..."

cd "$REPO_DIR/frontend" || error "Failed to navigate to frontend"

# Install dependencies
log "Installing frontend dependencies..."
corepack enable
yarn install --immutable || yarn install || error "Frontend dependency installation failed"

# Build frontend
log "Building frontend..."
yarn build || error "Frontend build failed"

# Copy built files to production directory
log "Copying frontend files..."
rsync -av --delete dist/ "$FRONTEND_DIR/dist/" || error "Failed to copy frontend dist"

# Create PM2 ecosystem config for frontend (static server)
cat > "$FRONTEND_DIR/ecosystem.config.js" << 'EOFPM2'
module.exports = {
  apps: [
    {
      name: 'frontend-production',
      cwd: '/var/www/nedaccess.today.com.na/frontend',
      script: 'npx',
      args: 'serve -s dist -l 3000',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        HOST: '0.0.0.0'
      },
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      error_file: '/var/log/nedaccess/frontend-error.log',
      out_file: '/var/log/nedaccess/frontend-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true
    }
  ]
};
EOFPM2

# Install serve package globally or locally
cd "$FRONTEND_DIR"
yarn add serve || npm install -g serve

# Restart frontend with PM2
log "Restarting frontend..."
pm2 delete frontend-production 2>/dev/null || true
pm2 start ecosystem.config.js
pm2 save

# ========================================
# NGINX RESTART
# ========================================
log "Restarting nginx..."
sudo nginx -t || error "nginx configuration test failed"
sudo systemctl reload nginx || error "nginx reload failed"

# ========================================
# VERIFICATION
# ========================================
log "Verifying deployment..."

# Check PM2 status
pm2 status

# Check nginx status
sudo systemctl status nginx --no-pager

log "=========================================="
log "✓ Deployment completed successfully!"
log "Tag: $TAG"
log "Backend: http://127.0.0.1:4000"
log "Frontend: http://127.0.0.1:3000"
log "Public URL: https://nedaccess.today.com.na"
log "=========================================="

