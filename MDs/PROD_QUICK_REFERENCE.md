# Production Quick Reference

## SSH Connection

```powershell
# Connect to production server
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
```

## Create Release & Deploy

```powershell
# 1. Create release tag (local machine)
cd C:\devs\NedAccess\NedAccess
.\create-production-release.ps1 -Version "v1.0.1"

# 2. Deploy to production (on server)
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62
/var/www/nedaccess.today.com.na/deploy-production.sh v1.0.1
```

## Quick Checks

```bash
# PM2 status
pm2 status

# View logs
pm2 logs backend-production --lines 50
pm2 logs frontend-production --lines 50

# Health check
curl https://nedaccess.today.com.na/api/healthz

# nginx status
sudo systemctl status nginx
```

## Common Operations

```bash
# Restart backend
pm2 restart backend-production

# Restart frontend
pm2 restart frontend-production

# Restart nginx
sudo systemctl restart nginx

# View nginx logs
tail -f /var/log/nedaccess/access.log
tail -f /var/log/nedaccess/error.log

# Check disk space
df -h

# Check memory
free -m
```

## Rollback

```bash
# Deploy previous version
/var/www/nedaccess.today.com.na/deploy-production.sh v1.0.0
```

## SSL Certificate

```bash
# Check certificate status
sudo certbot certificates

# Renew certificate manually
sudo certbot renew

# Auto-renewal test
sudo certbot renew --dry-run
```

## Database

- **Server:** w3.today-ww.net
- **Databases:** nedaccess, nedaccess_logs
- **User:** nedaccess_user

## Important Paths

- **Deployment Script:** `/var/www/nedaccess.today.com.na/deploy-production.sh`
- **Backend:** `/var/www/nedaccess.today.com.na/backend/`
- **Frontend:** `/var/www/nedaccess.today.com.na/frontend/`
- **Logs:** `/var/log/nedaccess/`
- **nginx Config:** `/etc/nginx/sites-available/nedaccess.today.com.na`

## URLs

- **Production:** https://nedaccess.today.com.na
- **API Health:** https://nedaccess.today.com.na/api/healthz
- **Staging:** https://nedaccess.today-ww.net

## Emergency Contacts

- Server IP: 102.218.213.62
- Database Server: w3.today-ww.net


