#!/bin/bash
# Production Server Setup Script for NedAccess
# This script sets up the production environment from scratch

set -euo pipefail

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

log() {
    echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')]${NC} $1"
}

error() {
    echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1"
    exit 1
}

warn() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1"
}

log "========================================"
log "NedAccess Production Server Setup"
log "========================================"
log ""

# Check if running as sudo/root
if [ "$EUID" -ne 0 ]; then 
    error "This script must be run with sudo"
fi

# Get the actual user (not root)
ACTUAL_USER="${SUDO_USER:-$USER}"
log "Running as: $ACTUAL_USER (with sudo)"

# ===========================================
# STEP 1: Create Directory Structure
# ===========================================
log "Step 1: Creating directory structure..."

mkdir -p /var/www/nedaccess.today.com.na/{backend,frontend}/{dist,uploads}
mkdir -p /var/www/nedaccess.today.com.na/source
mkdir -p /var/log/nedaccess

chown -R $ACTUAL_USER:$ACTUAL_USER /var/www/nedaccess.today.com.na
chown -R $ACTUAL_USER:$ACTUAL_USER /var/log/nedaccess

log "✓ Directory structure created"

# ===========================================
# STEP 2: Update System and Install Packages
# ===========================================
log "Step 2: Updating system packages..."

apt update && apt upgrade -y
log "✓ System updated"

# ===========================================
# STEP 3: Install nginx
# ===========================================
log "Step 3: Installing nginx..."

apt install -y nginx
systemctl enable nginx

log "✓ nginx installed"

# ===========================================
# STEP 4: Install Node.js and setup Corepack
# ===========================================
log "Step 4: Setting up Node.js environment..."

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    warn "Node.js not found. Please install Node.js v20.x manually:"
    warn "  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -"
    warn "  sudo apt-get install -y nodejs"
else
    NODE_VERSION=$(node -v)
    log "✓ Node.js $NODE_VERSION installed"
fi

# Enable corepack for Yarn Berry
if command -v corepack &> /dev/null; then
    corepack enable
    sudo -u $ACTUAL_USER corepack prepare yarn@4.10.3 --activate
    log "✓ Corepack and Yarn 4.10.3 configured"
else
    warn "Corepack not available. Please ensure Node.js v20+ is installed"
fi

# ===========================================
# STEP 5: Install/Verify PM2
# ===========================================
log "Step 5: Setting up PM2..."

if ! command -v pm2 &> /dev/null; then
    npm install -g pm2
    log "✓ PM2 installed"
else
    PM2_VERSION=$(pm2 -v)
    log "✓ PM2 $PM2_VERSION already installed"
fi

# Configure PM2 startup
sudo -u $ACTUAL_USER pm2 startup systemd -u $ACTUAL_USER --hp /home/$ACTUAL_USER | tail -n 1 | bash || true
log "✓ PM2 startup configured"

# ===========================================
# STEP 6: Configure nginx
# ===========================================
log "Step 6: Configuring nginx..."

# Create nginx configuration
cat > /etc/nginx/sites-available/nedaccess.today.com.na << 'NGINXCONF'
# Temporary HTTP-only configuration (will be updated after SSL cert generation)
server {
    listen 80;
    server_name nedaccess.today.com.na www.nedaccess.today.com.na;

    # Frontend static files
    root /var/www/nedaccess.today.com.na/frontend/dist;
    index index.html;

    # Logging
    access_log /var/log/nedaccess/access.log;
    error_log /var/log/nedaccess/error.log;

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;

    # Backend API proxy
    location /api {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 300s;
        proxy_connect_timeout 75s;
    }

    # Frontend SPA routing
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Static assets caching
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
NGINXCONF

# Enable the site
ln -sf /etc/nginx/sites-available/nedaccess.today.com.na /etc/nginx/sites-enabled/

# Remove default site if it exists
rm -f /etc/nginx/sites-enabled/default

# Test nginx configuration
nginx -t || error "nginx configuration test failed"

# Don't start nginx yet (no SSL certificates)
log "✓ nginx configured (will start after SSL setup)"

# ===========================================
# STEP 7: Install Certbot for SSL
# ===========================================
log "Step 7: Installing certbot..."

apt install -y certbot python3-certbot-nginx

log "✓ Certbot installed"
log ""
warn "NOTE: SSL certificates cannot be generated until DNS points to this server"
warn "Run this command after DNS is configured:"
warn "  sudo certbot --nginx -d nedaccess.today.com.na -d www.nedaccess.today.com.na"

# ===========================================
# STEP 8: Install rsync (needed for deployments)
# ===========================================
log "Step 8: Installing rsync..."

apt install -y rsync

log "✓ rsync installed"

# ===========================================
# STEP 9: Clone Git Repository
# ===========================================
log "Step 9: Cloning Git repository..."

if [ -d "/var/www/nedaccess.today.com.na/source/.git" ]; then
    log "Repository already exists, pulling latest..."
    cd /var/www/nedaccess.today.com.na/source
    sudo -u $ACTUAL_USER git pull
else
    log "Enter the Git repository URL:"
    read -r REPO_URL
    
    if [ -z "$REPO_URL" ]; then
        warn "No repository URL provided. Skipping git clone."
        warn "You'll need to clone manually later with:"
        warn "  cd /var/www/nedaccess.today.com.na"
        warn "  git clone <REPO_URL> source"
    else
        cd /var/www/nedaccess.today.com.na
        sudo -u $ACTUAL_USER git clone "$REPO_URL" source
        log "✓ Repository cloned"
    fi
fi

# ===========================================
# SUMMARY
# ===========================================
log ""
log "========================================"
log "✓ Production Server Setup Complete!"
log "========================================"
log ""
log "What was done:"
log "  ✓ Directory structure created"
log "  ✓ System packages updated"
log "  ✓ nginx installed and configured"
log "  ✓ Node.js and Yarn configured"
log "  ✓ PM2 installed and configured"
log "  ✓ Certbot installed"
log "  ✓ rsync installed"
log "  ✓ Git repository setup"
log ""
log "Next steps:"
log "  1. Configure DNS to point to this server (102.218.213.62)"
log "  2. Generate SSL certificates:"
log "     sudo certbot --nginx -d nedaccess.today.com.na -d www.nedaccess.today.com.na"
log "  3. Create .env files:"
log "     /var/www/nedaccess.today.com.na/backend/.env"
log "     /var/www/nedaccess.today.com.na/frontend/.env"
log "  4. Create databases:"
log "     nedaccess"
log "     nedaccess_logs"
log "  5. Deploy using:"
log "     /var/www/nedaccess.today.com.na/deploy-production.sh v1.0.0"
log ""
log "Deployment script location:"
log "  /var/www/nedaccess.today.com.na/deploy-production.sh"
log ""


