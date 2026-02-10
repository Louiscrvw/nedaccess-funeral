# NedAccess Production Deployment Guide

## Overview

This guide walks you through deploying NedAccess to the production server at `nedaccess.today.com.na`.

## Prerequisites

- Production server: `102.218.213.62` (nedaccessprodww1)
- Database server: `w3.today-ww.net`
- Databases: `nedaccess`, `nedaccess_logs`
- Database user: `nedaccess_user`
- Domain: `nedaccess.today.com.na`
- DNS must point to production server IP

## Files Created

All scripts and templates have been created in the repository:

- ✅ `setup-prod-ssh.ps1` - SSH key setup script
- ✅ `create-production-release.ps1` - Git tagging script
- ✅ `prod-server-setup.sh` - Server infrastructure setup
- ✅ `deploy-production.sh` - Deployment automation script
- ✅ `backend-prod.env.template` - Backend environment template
- ✅ `frontend-prod.env.template` - Frontend environment template
- ✅ `PRODUCTION_SETUP_MANUAL_STEPS.md` - Manual steps reference

## Step-by-Step Deployment Process

### Phase 1: Local Setup (Your Computer)

#### 1.1 SSH Key Setup ⚠️ MANUAL STEP REQUIRED

SSH key has been generated. You need to copy it to the production server:

```powershell
# Run from PowerShell in the NedAccess directory
cd C:\devs\NedAccess\NedAccess
.\setup-prod-ssh.ps1
```

**Enter the password when prompted** for `nedaccessprodww1@102.218.213.62`

After successful setup, test the connection:

```powershell
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62 "echo 'Connection successful!'"
```

### Phase 2: Production Server Setup

#### 2.1 Upload Server Setup Script

Upload the server setup script to the production server:

```powershell
scp -i $HOME\.ssh\id_ed25519_prod C:\devs\NedAccess\NedAccess\prod-server-setup.sh nedaccessprodww1@102.218.213.62:/tmp/
```

#### 2.2 Run Server Setup Script

SSH into the production server and run the setup script:

```powershell
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
```

On the server:

```bash
# Make script executable
chmod +x /tmp/prod-server-setup.sh

# Run with sudo
sudo bash /tmp/prod-server-setup.sh
```

This script will:
- ✅ Create directory structure
- ✅ Install nginx
- ✅ Configure nginx
- ✅ Install certbot
- ✅ Set up PM2
- ✅ Clone Git repository (you'll be prompted for URL)

When prompted for Git repository URL, provide your Git repository URL (e.g., `https://github.com/your-org/nedaccess.git`)

#### 2.3 Upload Deployment Script

Upload the main deployment script:

```powershell
scp -i $HOME\.ssh\id_ed25519_prod C:\devs\NedAccess\NedAccess\deploy-production.sh nedaccessprodww1@102.218.213.62:/var/www/nedaccess.today.com.na/
```

On the server, make it executable:

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
chmod +x /var/www/nedaccess.today.com.na/deploy-production.sh
```

### Phase 3: Database Setup ⚠️ MANUAL STEP REQUIRED

Connect to your SQL Server at `w3.today-ww.net` and ensure databases exist:

```sql
-- Verify databases exist
SELECT name FROM sys.databases WHERE name IN ('nedaccess', 'nedaccess_logs');

-- If not, create them
CREATE DATABASE nedaccess;
CREATE DATABASE nedaccess_logs;

-- Verify user permissions
USE nedaccess;
-- Check that nedaccess_user has appropriate permissions

USE nedaccess_logs;
-- Check that nedaccess_user has appropriate permissions
```

### Phase 4: Environment Configuration ⚠️ MANUAL STEP REQUIRED

#### 4.1 Generate Secrets

Generate secure secrets for production:

```bash
# On your local machine or server
# JWT Secret (64 chars)
openssl rand -base64 64

# Refresh Token Secret (64 chars)
openssl rand -base64 64

# Session Secret (48 chars)
openssl rand -base64 48
```

#### 4.2 Create Backend .env File

SSH into production server:

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
```

Create the backend .env file:

```bash
nano /var/www/nedaccess.today.com.na/backend/.env
```

Copy the content from `backend-prod.env.template` and fill in:
- `DB_PASSWORD` - Your database password
- `JWT_SECRET` - Generated secret from step 4.1
- `REFRESH_TOKEN_SECRET` - Generated secret from step 4.1
- Any AWS credentials if needed
- SMTP settings if needed

Save and secure the file:

```bash
chmod 600 /var/www/nedaccess.today.com.na/backend/.env
```

#### 4.3 Create Frontend .env File

Create the frontend .env file:

```bash
nano /var/www/nedaccess.today.com.na/frontend/.env
```

Copy content from `frontend-prod.env.template`:

```env
VITE_API_BASE_URL=https://nedaccess.today.com.na/api
VITE_APP_ENV=production
```

Save and secure:

```bash
chmod 600 /var/www/nedaccess.today.com.na/frontend/.env
```

### Phase 5: DNS Configuration ⚠️ MANUAL STEP REQUIRED

Configure DNS for `nedaccess.today.com.na`:

1. Add/Update A Record:
   - **Host:** `@` (or `nedaccess.today.com.na`)
   - **Type:** A
   - **Value:** `102.218.213.62`
   - **TTL:** 300 (or default)

2. Add WWW Record (optional):
   - **Host:** `www`
   - **Type:** CNAME
   - **Value:** `nedaccess.today.com.na`
   - **TTL:** 300 (or default)

3. Verify DNS propagation:

```bash
nslookup nedaccess.today.com.na
# Should return 102.218.213.62
```

### Phase 6: SSL Certificate Setup

After DNS is configured, generate SSL certificates:

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62

# Generate certificates
sudo certbot --nginx -d nedaccess.today.com.na -d www.nedaccess.today.com.na
```

Follow the prompts:
- Enter email address for renewal notifications
- Agree to terms
- Choose whether to share email with EFF
- Certbot will automatically configure nginx for HTTPS

Test auto-renewal:

```bash
sudo certbot renew --dry-run
```

### Phase 7: Create Production Release

On your local machine, create the first production release tag:

```powershell
cd C:\devs\NedAccess\NedAccess
.\create-production-release.ps1 -Version "v1.0.0"
```

This will:
- Checkout the staging branch
- Pull latest changes
- Create an annotated git tag `v1.0.0`
- Push the tag to remote

### Phase 8: Deploy to Production

SSH into production server and run the deployment:

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62

# Run deployment with the tag
/var/www/nedaccess.today.com.na/deploy-production.sh v1.0.0
```

The deployment script will:
1. Fetch and checkout the specified tag from Git
2. Build backend (install deps, compile TypeScript)
3. Copy backend files to production directory
4. Run database migrations
5. Sync form dropdown values
6. Configure and start backend with PM2
7. Build frontend (install deps, run vite build)
8. Copy frontend files to production directory
9. Configure and start frontend with PM2
10. Reload nginx
11. Verify deployment health

### Phase 9: Verification

After deployment, verify everything is working:

#### 9.1 Check PM2 Status

```bash
pm2 status
```

Expected output:
```
┌─────┬────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┐
│ id  │ name                   │ mode        │ ↺       │ status  │ cpu      │ memory │
├─────┼────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┤
│ 0   │ backend-production     │ fork        │ 0       │ online  │ 0%       │ 120 MB │
│ 1   │ frontend-production    │ fork        │ 0       │ online  │ 0%       │ 60 MB  │
└─────┴────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┘
```

#### 9.2 Check Application Health

```bash
# Backend health check
curl http://127.0.0.1:4000/healthz
# Should return: {"status":"ok"}

# Frontend check
curl -I http://127.0.0.1:3000
# Should return: 200 OK

# Public URL check (with SSL)
curl -I https://nedaccess.today.com.na
# Should return: 200 OK
```

#### 9.3 Check nginx

```bash
sudo systemctl status nginx
# Should show: active (running)

# Check logs
tail -f /var/log/nedaccess/access.log
tail -f /var/log/nedaccess/error.log
```

#### 9.4 Check PM2 Logs

```bash
pm2 logs backend-production --lines 50
pm2 logs frontend-production --lines 50
```

#### 9.5 Test Application

1. Open browser: `https://nedaccess.today.com.na`
2. Verify login page loads
3. Try logging in
4. Check browser console for errors
5. Test API endpoints

### Phase 10: Configure PM2 Monitoring

Set up log rotation and monitoring:

```bash
# Install PM2 log rotate module
pm2 install pm2-logrotate

# Configure log rotation
pm2 set pm2-logrotate:max_size 50M
pm2 set pm2-logrotate:retain 10
pm2 set pm2-logrotate:compress true

# View monitoring dashboard
pm2 monit
```

## Future Deployments

For subsequent deployments, the workflow is simple:

### 1. Test on Staging

Ensure changes are tested on staging server first.

### 2. Create Release Tag (Local Machine)

```powershell
cd C:\devs\NedAccess\NedAccess
.\create-production-release.ps1 -Version "v1.1.0"
```

### 3. Deploy to Production

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
/var/www/nedaccess.today.com.na/deploy-production.sh v1.1.0
```

### 4. Verify

Check PM2 status, logs, and application functionality.

## Rollback Procedure

If a deployment fails or has issues:

```bash
# SSH into production
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62

# List recent tags
cd /var/www/nedaccess.today.com.na/source
git tag -l --sort=-v:refname | head -10

# Deploy previous version
/var/www/nedaccess.today.com.na/deploy-production.sh v1.0.0
```

## Troubleshooting

### Backend Won't Start

```bash
# Check PM2 logs
pm2 logs backend-production

# Check .env file exists and is readable
ls -la /var/www/nedaccess.today.com.na/backend/.env

# Verify database connection
# Check that DB_HOST, DB_USER, DB_PASSWORD are correct in .env

# Restart backend manually
pm2 restart backend-production
```

### Frontend Won't Start

```bash
# Check PM2 logs
pm2 logs frontend-production

# Verify dist directory exists
ls -la /var/www/nedaccess.today.com.na/frontend/dist/

# Restart frontend manually
pm2 restart frontend-production
```

### nginx Not Working

```bash
# Check nginx status
sudo systemctl status nginx

# Test configuration
sudo nginx -t

# Check error logs
sudo tail -f /var/log/nginx/error.log
tail -f /var/log/nedaccess/error.log

# Restart nginx
sudo systemctl restart nginx
```

### SSL Certificate Issues

```bash
# Check certificate status
sudo certbot certificates

# Renew manually
sudo certbot renew --force-renewal

# Restart nginx after renewal
sudo systemctl restart nginx
```

### Database Connection Issues

```bash
# Test database connection from server
# Install SQL Server tools if needed
sudo apt install mssql-tools

# Test connection
sqlcmd -S w3.today-ww.net -U nedaccess_user -P '<password>' -Q "SELECT @@VERSION"
```

## Monitoring and Maintenance

### Daily Checks

```bash
# Check PM2 status
pm2 status

# Check application health
curl https://nedaccess.today.com.na/api/healthz

# Check disk space
df -h

# Check memory usage
free -m
```

### Weekly Tasks

- Review PM2 logs for errors
- Check SSL certificate expiration (`sudo certbot certificates`)
- Review nginx access logs for unusual activity
- Verify database backups are running

### Monthly Tasks

- Update system packages: `sudo apt update && sudo apt upgrade`
- Review and rotate old log files
- Test rollback procedure
- Review security updates

## Important Files and Paths

### On Production Server

- **Backend App:** `/var/www/nedaccess.today.com.na/backend/`
- **Frontend App:** `/var/www/nedaccess.today.com.na/frontend/`
- **Git Source:** `/var/www/nedaccess.today.com.na/source/`
- **Deployment Script:** `/var/www/nedaccess.today.com.na/deploy-production.sh`
- **Logs:** `/var/log/nedaccess/`
- **nginx Config:** `/etc/nginx/sites-available/nedaccess.today.com.na`
- **SSL Certificates:** `/etc/letsencrypt/live/nedaccess.today.com.na/`

### Environment Files

- **Backend .env:** `/var/www/nedaccess.today.com.na/backend/.env`
- **Frontend .env:** `/var/www/nedaccess.today.com.na/frontend/.env`

### PM2

- **PM2 Config:** Auto-generated during deployment
- **PM2 Logs:** `/var/log/nedaccess/backend-*.log`, `/var/log/nedaccess/frontend-*.log`
- **PM2 Status:** `pm2 status`
- **PM2 Startup:** Configured to auto-start on server reboot

## Security Best Practices

1. ✅ SSH key authentication (no passwords)
2. ✅ SSL/TLS encryption (HTTPS only)
3. ✅ Secure .env files (`chmod 600`)
4. ✅ Rate limiting configured
5. ✅ Security headers in nginx
6. ✅ Separate log database
7. ⚠️ **TODO:** Configure firewall (allow 80, 443, 22 only)
8. ⚠️ **TODO:** Set up database backups
9. ⚠️ **TODO:** Configure monitoring/alerting

## Support Information

- **Staging URL:** https://nedaccess.today-ww.net
- **Production URL:** https://nedaccess.today.com.na
- **SSH Key:** `$HOME\.ssh\id_ed25519_prod`
- **Server User:** nedaccessprodww1
- **Server IP:** 102.218.213.62

## Deployment Workflow Diagram

```
┌─────────────────┐
│  Staging Tests  │
│   (Complete)    │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ Create Release  │
│  Tag (v1.x.x)   │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ Run Deployment  │
│  Script on Prod │
└────────┬────────┘
         │
         ├─────► Fetch & Checkout Tag
         ├─────► Build Backend
         ├─────► Build Frontend
         ├─────► Run Migrations
         ├─────► Restart PM2 Apps
         ├─────► Reload nginx
         │
         ▼
┌─────────────────┐
│    Verify       │
│  Health Checks  │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Production     │
│    LIVE! 🚀     │
└─────────────────┘
```

## New Features: User Portal + AWS Face Liveness

### Important Documentation

This deployment includes major new features that require additional configuration:

1. **User Self-Service Portal** - Master feature flag controls access to dashboard, products, KYC, applications, and vault
2. **AWS Rekognition Face Liveness** - Integrated into KYC verification flow

### Required Reading

Before deploying to production, review these guides:

- **[docs/DEPLOYMENT_LIVENESS.md](../docs/DEPLOYMENT_LIVENESS.md)** - Complete deployment guide for user portal and liveness features
- **[docs/AWS_IAM_LIVENESS_SETUP.md](../docs/AWS_IAM_LIVENESS_SETUP.md)** - AWS IAM role configuration for Rekognition

### Quick Start

After standard deployment:

1. **Configure AWS IAM** (one-time setup):
   - Create IAM role with Rekognition permissions
   - Get Role ARN
   - Update `LIVENESS_STS_ROLE_ARN` in `.env`

2. **Insert Feature Flag**:
   ```sql
   INSERT INTO aws_config (config_key, config_value, value_type, category, description, is_sensitive)
   VALUES ('enable_user_portal', 'false', 'boolean', 'feature_flags', 'Master toggle for user portal', 0);
   ```

3. **Test Liveness**:
   - Deploy with flag OFF
   - Test liveness endpoints
   - Monitor logs

4. **Enable Portal**:
   - Set `enable_user_portal = 'true'` via admin UI
   - Changes take effect in 5 minutes

5. **Monitor**:
   - Check liveness success rates
   - Monitor AWS costs
   - Review PM2 logs

## Conclusion

This guide provides a complete production deployment process for NedAccess. All scripts and templates have been created and are ready to use. The deployment process ensures:

- ✅ Production never gets ahead of staging (tag-based deployment)
- ✅ Repeatable deployments (automated scripts)
- ✅ Easy rollback (git tags)
- ✅ Secure configuration (SSH keys, SSL, secure env files)
- ✅ Monitoring and logging (PM2, nginx, application logs)
- ✅ Feature flag control (gradual rollout)
- ✅ AWS integration (Rekognition Face Liveness)

Follow the steps in order, and you'll have a production-ready deployment in no time!


