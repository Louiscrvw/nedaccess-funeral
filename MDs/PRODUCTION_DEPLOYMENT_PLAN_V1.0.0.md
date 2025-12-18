# Production Deployment Plan - v1.0.0

**Created:** 2025-12-17  
**Status:** Ready for Execution  
**Deployment Method:** PowerShell Scripts (Same pattern as staging)

## Overview

Deploy NedAccess to production using PowerShell deployment scripts (same pattern as staging). This will:

1. Create production release tag `v1.0.0` from staging branch
2. Deploy backend to production server
3. Deploy frontend to production server
4. Verify deployment health

## Prerequisites Check

Before deploying, verify these are complete:

### Server Setup

- [ ] SSH key exists at `$HOME\.ssh\id_ed25519_prod`
- [ ] Can SSH to production server without password
- [ ] Server directories exist: `/var/www/backend-production/` and `/var/www/frontend-production/`
- [ ] Release directories created: `releases/`, `uploads/`, `shared/`
- [ ] Backend `.env` file exists at `/var/www/backend-production/shared/.env`
- [ ] Frontend `.env` file exists (if needed)

### Database

- [ ] Production databases exist: `nedaccess`, `nedaccess_logs`
- [ ] Database connection configured in backend `.env`

### DNS & SSL

- [ ] DNS configured: `nedaccess.today.com.na` → `102.218.213.62`
- [ ] SSL certificates installed (certbot)

## Deployment Steps

### Step 1: Verify Current State

**Check staging branch is up to date:**

```powershell
cd C:\devs\NedAccess\NedAccess
git checkout staging
git pull origin staging
```

**Verify staging is working:**

- Test staging URL: https://nedaccess.today-ww.net
- Confirm no critical errors

### Step 2: Create Production Release Tag

**Create and push release tag:**

```powershell
cd C:\devs\NedAccess\NedAccess
.\create-production-release.ps1 -Version "v1.0.0"
```

This script will:

- Switch to staging branch
- Pull latest changes
- Create annotated tag `v1.0.0`
- Push tag to remote repository

**Files involved:**

- `create-production-release.ps1` - Tag creation script

### Step 3: Deploy Backend

**Run backend deployment:**

```powershell
cd C:\devs\NedAccess\NedAccess\backend
.\deploy-production.ps1
```

This script will:

1. Build backend locally (TypeScript compilation)
2. Create `ecosystem.config.js` with production settings
3. Create `.yarnrc.yml` for node-modules linker
4. Package: `ecosystem.config.js`, `.yarnrc.yml`, `package.json`, `yarn.lock`, `dist/`
5. Upload `build.tgz` to `/var/www/backend-production/uploads/`
6. SSH into server and:
   - Create timestamped release directory
   - Extract tarball
   - Copy `.env` from `shared/` folder
   - Install dependencies with `yarn install --immutable`
   - Run database migrations: `yarn typeorm migration:run`
   - Sync form dropdowns: `yarn sync:dropdowns`
   - Update symlink: `current` → new release
   - Restart PM2: `pm2 restart backend-production`
   - Verify health: `curl http://127.0.0.1:4000/healthz`

**Files involved:**

- `backend/deploy-production.ps1` - Backend deployment script
- `backend/src/**` - Source code to build
- `backend/ecosystem.config.js` - PM2 config (generated during deploy)

**Server paths:**

- Upload: `/var/www/backend-production/uploads/build.tgz`
- Releases: `/var/www/backend-production/releases/TIMESTAMP/`
- Current: `/var/www/backend-production/current/` (symlink)
- Shared: `/var/www/backend-production/shared/.env`

### Step 4: Deploy Frontend

**Run frontend deployment:**

```powershell
cd C:\devs\NedAccess\NedAccess\frontend
.\deploy-production.ps1
```

This script will:

1. Build frontend locally (Vite bundling)
2. Create `ecosystem.config.cjs` for PM2 static server
3. Create `.yarnrc.yml` for node-modules linker
4. Package: `ecosystem.config.cjs`, `.yarnrc.yml`, `package.json`, `yarn.lock`, `dist/`
5. Upload `build.tgz` to `/var/www/frontend-production/uploads/`
6. SSH into server and:
   - Create timestamped release directory
   - Extract tarball
   - Install dependencies: `yarn install --immutable`
   - Install `serve` package for static serving
   - Update symlink: `current` → new release
   - Update nginx static files: `rsync -a dist/ /var/www/frontend-production-static/`
   - Restart PM2: `pm2 restart frontend-production`
   - Reload nginx: `sudo systemctl reload nginx`

**Files involved:**

- `frontend/deploy-production.ps1` - Frontend deployment script
- `frontend/src/**` - Source code to build
- `frontend/ecosystem.config.cjs` - PM2 config (generated during deploy)

**Server paths:**

- Upload: `/var/www/frontend-production/uploads/build.tgz`
- Releases: `/var/www/frontend-production/releases/TIMESTAMP/`
- Current: `/var/www/frontend-production/current/` (symlink)
- Static: `/var/www/frontend-production-static/` (nginx serves from here)

### Step 5: Verification

**Check PM2 status:**

```powershell
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "pm2 status"
```

Expected output:

- `backend-production` - online
- `frontend-production` - online

**Check health endpoints:**

```powershell
# Backend health
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "curl -s http://127.0.0.1:4000/healthz"
# Should return: {"status":"ok"}

# Frontend check
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "curl -I http://127.0.0.1:3000"
# Should return: 200 OK

# Public URL (with SSL)
curl -I https://nedaccess.today.com.na
# Should return: 200 OK
```

**Check logs:**

```powershell
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "pm2 logs backend-production --lines 30"
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "pm2 logs frontend-production --lines 30"
```

**Browser test:**

- Open: https://nedaccess.today.com.na
- Verify login page loads
- Test login functionality
- Check browser console for errors

## Rollback Procedure

If deployment fails or issues are found:

**Backend rollback:**

```powershell
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
cd /var/www/backend-production
ls -lt releases/  # Find previous release
rm -f current
ln -s releases/PREVIOUS_TIMESTAMP current
pm2 restart backend-production
```

**Frontend rollback:**

```powershell
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
cd /var/www/frontend-production
ls -lt releases/  # Find previous release
rm -f current
ln -s releases/PREVIOUS_TIMESTAMP current
rsync -a current/dist/ /var/www/frontend-production-static/
pm2 restart frontend-production
sudo systemctl reload nginx
```

## Critical Configuration

### Backend PM2 Config

- **Name:** `backend-production`
- **Port:** `4000`
- **Host:** `0.0.0.0` (must be 0.0.0.0, not 127.0.0.1)
- **Script:** `node dist/server.js`
- **Working Dir:** `/var/www/backend-production/current`

### Frontend PM2 Config

- **Name:** `frontend-production`
- **Port:** `3000`
- **Host:** `0.0.0.0`
- **Script:** `npx serve -s dist -l 3000`
- **Working Dir:** `/var/www/frontend-production/current`

### Environment Files

- **Backend:** `/var/www/backend-production/shared/.env` (copied to each release)
- **Frontend:** Optional, usually not needed (API URL set at build time)

## Troubleshooting

### Backend Won't Start

- Check PM2 logs: `pm2 logs backend-production`
- Verify `.env` exists in `shared/` folder
- Check database connection in `.env`
- Verify migrations completed: Check logs for migration output
- Check port binding: `ss -tlnp | grep :4000` should show `0.0.0.0:4000`

### Frontend Won't Start

- Check PM2 logs: `pm2 logs frontend-production`
- Verify `dist/` directory exists in release
- Check `serve` package installed: `yarn list serve`
- Verify nginx static files updated: `ls -la /var/www/frontend-production-static/`

### Health Check Fails

- Check backend is listening: `curl http://127.0.0.1:4000/healthz`
- Check nginx proxy config for `/api` routes
- Verify SSL certificate is valid: `sudo certbot certificates`

## Post-Deployment

### Monitor for 15-30 minutes

- Watch PM2 logs for errors
- Check application functionality
- Monitor error rates
- Verify database connections

### Configure Log Rotation (if not done)

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 50M
pm2 set pm2-logrotate:retain 10
pm2 set pm2-logrotate:compress true
```

## Documentation References

- **Full Guide:** `MDs/PRODUCTION_DEPLOYMENT_GUIDE.md`
- **Quick Reference:** `MDs/PROD_QUICK_REFERENCE.md`
- **Setup Status:** `MDs/PRODUCTION_SETUP_STATUS.md`

## Server Details

- **Server IP:** 102.218.213.62
- **SSH User:** nedaccessprodww1
- **SSH Key:** `$HOME\.ssh\id_ed25519_prod`
- **Domain:** nedaccess.today.com.na
- **Backend Port:** 4000
- **Frontend Port:** 3000

## Deployment Checklist

Use this checklist to track progress:

- [ ] 1. Verify prerequisites (SSH, directories, .env files, database, DNS, SSL)
- [ ] 2. Verify staging branch is up to date
- [ ] 3. Verify staging environment is working
- [ ] 4. Create production release tag v1.0.0
- [ ] 5. Deploy backend to production
- [ ] 6. Verify backend deployment (PM2 status, health check, logs)
- [ ] 7. Deploy frontend to production
- [ ] 8. Verify frontend deployment (PM2 status, nginx, logs)
- [ ] 9. Test public URL (https://nedaccess.today.com.na)
- [ ] 10. Test login functionality
- [ ] 11. Monitor for 15-30 minutes
- [ ] 12. Configure PM2 log rotation (if not already done)

## Quick Command Reference

### Create Release Tag

```powershell
cd C:\devs\NedAccess\NedAccess
.\create-production-release.ps1 -Version "v1.0.0"
```

### Deploy Backend

```powershell
cd C:\devs\NedAccess\NedAccess\backend
.\deploy-production.ps1
```

### Deploy Frontend

```powershell
cd C:\devs\NedAccess\NedAccess\frontend
.\deploy-production.ps1
```

### Verify Deployment

```powershell
# PM2 Status
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "pm2 status"

# Health Checks
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "curl -s http://127.0.0.1:4000/healthz"
curl -I https://nedaccess.today.com.na

# View Logs
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "pm2 logs backend-production --lines 50"
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "pm2 logs frontend-production --lines 50"
```

## Notes

- This deployment uses the same PowerShell script pattern as staging deployments
- Backend and frontend are deployed independently
- Each deployment creates a timestamped release directory for easy rollback
- Migrations run automatically during backend deployment
- Form dropdowns are synced automatically during backend deployment
- Health checks verify deployment success before completion
