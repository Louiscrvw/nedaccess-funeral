#!/bin/bash
# One-time bootstrap for the NedAccess Ubuntu dev machine.
# No git/GitHub access is needed on this machine - push this script (and its
# sibling files) over from Windows with push-setup-to-server.ps1, which also
# runs it for you:
#   cd deploy\dev
#   .\push-setup-to-server.ps1
#
# After this completes, deploy the app itself from your Windows PC with:
#   cd backend  ; .\deploy-dev.ps1
#   cd frontend ; .\deploy-dev.ps1
#
# This script is idempotent - safe to re-run.

set -euo pipefail

echo "==> Installing base packages"
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg lsb-release rsync

echo "==> Installing Node.js 20"
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | grep -oE '[0-9]+' | head -1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -v

echo "==> Enabling Corepack (Yarn)"
sudo corepack enable
corepack prepare yarn@4.10.3 --activate

echo "==> Installing PM2"
sudo npm install -g pm2

echo "==> Installing Docker + Compose plugin"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
  echo "NOTE: log out/in (or 'newgrp docker') for the docker group to take effect"
fi

echo "==> Installing Nginx"
sudo apt-get install -y nginx

echo "==> Creating deployment directory structure"
sudo mkdir -p \
  /var/www/backend-dev/releases \
  /var/www/backend-dev/shared \
  /var/www/backend-dev/uploads \
  /var/www/frontend-dev/uploads \
  /var/www/nedaccess/frontend/dist
sudo chown -R "$USER":"$USER" /var/www/backend-dev /var/www/frontend-dev /var/www/nedaccess

echo "==> Starting SQL Server + Redis containers"
cd "$(dirname "$0")"
docker compose -f docker-compose.dev.yml up -d

echo "==> Waiting for SQL Server to become healthy..."
for i in $(seq 1 30); do
  status=$(docker inspect --format='{{.State.Health.Status}}' nedaccess-mssql-dev 2>/dev/null || echo "starting")
  if [ "$status" = "healthy" ]; then
    echo "SQL Server is healthy"
    break
  fi
  sleep 2
done

echo "==> Creating NedAccess / NedAccess_logs databases"
docker exec -i nedaccess-mssql-dev /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "${MSSQL_SA_PASSWORD:-YourStrong!Passw0rd}" -i /dev/stdin < init-databases.sql

echo "==> Installing Nginx site config"
sudo cp nginx-nedaccess-dev.conf /etc/nginx/sites-available/nedaccess-dev
sudo ln -sf /etc/nginx/sites-available/nedaccess-dev /etc/nginx/sites-enabled/nedaccess-dev
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx

echo ""
echo "=================================================================="
echo " Remaining manual steps:"
echo " 1. Add your Windows PC's SSH public key to this machine, e.g.:"
echo "      ssh-copy-id -i ~/.ssh/id_ed25519 $USER@192.168.1.84   (run on Windows/PowerShell)"
echo " 2. Create /var/www/backend-dev/shared/.env (copy backend/.env.example,"
echo "    fill in JWT_SECRET, DB creds matching docker-compose.dev.yml, etc.)"
echo " 3. From your Windows PC, run:"
echo "      cd backend  ; .\\deploy-dev.ps1"
echo "      cd frontend ; .\\deploy-dev.ps1"
echo " 4. Browse to http://192.168.1.84/"
echo "=================================================================="
