#!/bin/bash
set -euo pipefail
echo "[REMOTE] Starting PRODUCTION deploy on $(hostname) at $(date -Is)"
rel=/var/www/frontend-production/releases/$(date +%Y%m%d%H%M%S)
echo "[REMOTE] Release dir: $rel"
mkdir -p "$rel"
echo "[REMOTE] Extracting build.tgz"
tar xzf /var/www/frontend-production/uploads/build.tgz -C "$rel"
echo "[REMOTE] Updating current symlink"
rm -f /var/www/frontend-production/current
ln -s "$rel" /var/www/frontend-production/current
cd /var/www/frontend-production/current
export PATH="$HOME/.local/bin:$HOME/.yarn/bin:/usr/local/bin:/usr/bin:$PATH"
echo "[REMOTE] Node: $(node -v 2>/dev/null || echo notfound), Yarn: $(yarn -v 2>/dev/null || echo notfound)"
echo "[REMOTE] Using pre-configured .yarnrc.yml for node_modules"
rm -f .pnp.cjs .pnp.loader.mjs || true
if command -v corepack >/dev/null 2>&1; then
  echo "[REMOTE] Using corepack yarn"
  corepack enable >/dev/null 2>&1 || true
  corepack prepare yarn@4.10.3 --activate >/dev/null 2>&1 || true
  corepack yarn -v || true
  echo "[REMOTE] Installing deps (immutable)"
  corepack yarn install --immutable || corepack yarn install
else
  echo "[REMOTE] Corepack not found; using yarn"
  yarn -v || true
  echo "[REMOTE] Installing deps (frozen-lockfile)"
  yarn install --frozen-lockfile || yarn install
fi
echo "[REMOTE] Verifying node_modules exists"
if [ ! -d "node_modules" ]; then
  echo "[REMOTE] ERROR: node_modules not found after install" >&2
  exit 1
fi
echo "[REMOTE] Installing serve locally for static site serving"
if command -v corepack >/dev/null 2>&1; then
  corepack yarn add serve
else
  yarn add serve
fi
echo "[REMOTE] Using pre-configured ecosystem.config.cjs"
if command -v pm2 >/dev/null 2>&1; then
  echo "[REMOTE] Restarting PM2 app frontend-production"
  pm2 delete frontend-production >/dev/null 2>&1 || true
  pm2 start ecosystem.config.cjs
  pm2 save
  echo "[REMOTE] Waiting 5 seconds for server to start..."
  sleep 5
  echo "[REMOTE] Testing health endpoint"
  if curl -s http://127.0.0.1:3000/ >/dev/null; then
    echo "[REMOTE] ✅ Health check passed"
  else
    echo "[REMOTE] ❌ Health check failed" >&2
    pm2 logs frontend-production --lines 10 --nostream || true
    exit 1
  fi
  echo "[REMOTE] PM2 status:"
  pm2 status frontend-production || true
else
  echo "pm2 not found in PATH" >&2
  exit 1
fi
echo "[REMOTE] Updating nginx static files"
# Use environment variables or defaults for production paths
DOC_ROOT_BASE="${DOC_ROOT_BASE:-/var/www/nedaccess.today.com.na}"
if [ -d "$DOC_ROOT_BASE/frontend" ]; then
  echo "[REMOTE] Copying new files to nginx static directory: $DOC_ROOT_BASE/frontend/dist"
  mkdir -p "$DOC_ROOT_BASE/frontend/dist/assets"
  cp "$rel/dist/index.html" "$DOC_ROOT_BASE/frontend/dist/"
  cp -r "$rel/dist/assets/"* "$DOC_ROOT_BASE/frontend/dist/assets/" 2>/dev/null || true
  echo "[REMOTE] ✅ Nginx static files updated"
else
  echo "[REMOTE] ⚠️  Nginx static directory not found at $DOC_ROOT_BASE/frontend, skipping static file update"
fi
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/frontend-production/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] ✅ Removed $((release_count - 15)) old releases"
else
  echo "[REMOTE] ℹ️  Only $release_count releases, no cleanup needed"
fi
echo "[REMOTE] PRODUCTION deploy finished successfully at $(date -Is)"

