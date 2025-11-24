# Maintenance Mode

This application supports a maintenance mode flag that blocks all user access while allowing admins to bypass the restriction.

## How It Works

When `MAINTENANCE_MODE=true` is set in the environment:
- All API requests return `503 Service Unavailable` with a maintenance message
- Frontend automatically redirects users to `/maintenance` page
- **Admin and Ops users can still access the system** (configurable)
- Health check endpoints (`/healthz`, `/health`) continue to work for monitoring

## Enabling Maintenance Mode

### Method 1: Environment Variable (Recommended)

**On the server (via PM2):**

```bash
# SSH into the server
ssh deployer@your-server

# Update the .env file
cd /var/www/backend-staging/current
echo "MAINTENANCE_MODE=true" >> .env

# Restart the backend to apply
pm2 restart backend-staging
```

### Method 2: PM2 Ecosystem Config

Update `ecosystem.config.js` to include maintenance mode:

```javascript
module.exports = {
  apps: [{
    name: 'backend-staging',
    script: 'node dist/server.js',
    env: {
      NODE_ENV: 'production',
      PORT: '4001',
      HOST: '0.0.0.0',
      MAINTENANCE_MODE: 'true'  // Add this line
    }
  }]
}
```

Then restart:
```bash
pm2 restart backend-staging
```

### Method 3: PowerShell Deployment Script

Add maintenance mode to your deployment script:

```powershell
# In deploy-staging.ps1 or similar
$maintenanceMode = $true  # Set to $true to enable, $false to disable

# In the .env generation section
$envContent = @"
NODE_ENV=production
PORT=4001
HOST=0.0.0.0
MAINTENANCE_MODE=$maintenanceMode
# ... other env vars ...
"@
```

## Disabling Maintenance Mode

Simply set `MAINTENANCE_MODE=false` or remove the variable entirely, then restart the backend:

```bash
# Remove from .env or set to false
cd /var/www/backend-staging/current
sed -i '/MAINTENANCE_MODE/d' .env  # Remove the line
# OR
sed -i 's/MAINTENANCE_MODE=true/MAINTENANCE_MODE=false/' .env  # Set to false

# Restart backend
pm2 restart backend-staging
```

## Admin Bypass

By default, users with `admin` or `ops` roles can bypass maintenance mode and continue using the system.

This is useful for:
- Testing the system during maintenance
- Making configuration changes
- Monitoring the maintenance process

To **disable** admin bypass, update `backend/src/app.ts`:

```typescript
// Change this line
app.use(checkMaintenanceMode({ allowAdmins: true }));

// To this
app.use(checkMaintenanceMode({ allowAdmins: false }));
```

## Frontend Experience

When maintenance mode is active, users will see:
- A friendly "Under Maintenance" page
- Information about what's happening
- A "Check Status" button to try again
- Estimated return time

**Admin users** will see a console log message but can continue using the system normally.

## API Response

When maintenance mode is active, the API returns:

```json
{
  "error": "maintenance_mode",
  "message": "The system is currently under maintenance. Please try again later.",
  "maintenanceMode": true,
  "retryAfter": 3600
}
```

Status Code: `503 Service Unavailable`

## Deployment Workflow with Maintenance Mode

### Before Major Updates

```bash
# 1. Enable maintenance mode
echo "MAINTENANCE_MODE=true" >> /var/www/backend-staging/current/.env
pm2 restart backend-staging

# 2. Wait for active requests to complete (30 seconds)
sleep 30

# 3. Deploy new version
./deploy-staging.ps1

# 4. Test as admin (you can still access the system)
curl https://your-api.com/healthz

# 5. Disable maintenance mode
sed -i '/MAINTENANCE_MODE/d' /var/www/backend-staging/current/.env
pm2 restart backend-staging
```

### For Database Migrations

```bash
# 1. Enable maintenance mode
echo "MAINTENANCE_MODE=true" >> /var/www/backend-staging/current/.env
pm2 restart backend-staging

# 2. Run migrations
cd /var/www/backend-staging/current
yarn typeorm -- migration:run

# 3. Disable maintenance mode
sed -i '/MAINTENANCE_MODE/d' .env
pm2 restart backend-staging
```

## Monitoring

### Check if Maintenance Mode is Active

```bash
# Via health endpoint
curl https://your-api.com/healthz

# Check PM2 environment
pm2 describe backend-staging | grep MAINTENANCE_MODE

# Check .env file
grep MAINTENANCE_MODE /var/www/backend-staging/current/.env
```

### View Logs

```bash
# Watch for maintenance mode logs
pm2 logs backend-staging | grep MAINTENANCE

# Should see messages like:
# [MAINTENANCE] Request blocked due to maintenance mode
# [MAINTENANCE] Admin/Ops user bypassing maintenance mode
```

## Testing

### Test Maintenance Mode Locally

```bash
# Backend
cd backend
echo "MAINTENANCE_MODE=true" > .env.local
yarn dev

# Try accessing API
curl http://localhost:4001/healthz
# Should work (health check always allowed)

curl http://localhost:4001/profile
# Should return 503 if not authenticated as admin
```

### Test as Admin

```bash
# Login as admin user
curl -X POST http://localhost:4001/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password"}'

# Make requests with admin session
# Should work even with MAINTENANCE_MODE=true
```

## Troubleshooting

### Maintenance page not showing

1. Check backend is actually returning 503:
   ```bash
   curl -i https://your-api.com/profile
   # Should see: HTTP/1.1 503 Service Unavailable
   ```

2. Check response includes `maintenanceMode: true`:
   ```bash
   curl https://your-api.com/profile
   # Should see: {"error":"maintenance_mode","maintenanceMode":true,...}
   ```

3. Clear browser cache and reload

### Can't access system as admin

1. Verify admin role:
   ```sql
   SELECT id, email, roles FROM users WHERE email = 'your@email.com';
   ```

2. Check middleware configuration in `backend/src/app.ts`:
   ```typescript
   app.use(checkMaintenanceMode({ allowAdmins: true }));
   ```

3. Check logs for bypass message:
   ```bash
   pm2 logs backend-staging --lines 50 | grep "bypassing maintenance"
   ```

### Forgot to disable maintenance mode

```bash
# Quick disable
ssh deployer@your-server
sed -i '/MAINTENANCE_MODE/d' /var/www/backend-staging/current/.env
pm2 restart backend-staging
```

## Best Practices

1. **Announce maintenance in advance** - Notify users via email or in-app notification
2. **Use during low-traffic periods** - Check analytics for best time
3. **Keep maintenance windows short** - Aim for < 30 minutes
4. **Test as admin first** - Verify updates work before disabling maintenance mode
5. **Monitor logs** - Watch for errors during maintenance
6. **Have a rollback plan** - Keep previous release available
7. **Document each maintenance** - Note what was done and duration

## Integration with CI/CD

### GitHub Actions Example

```yaml
- name: Enable Maintenance Mode
  run: |
    ssh deployer@server "echo 'MAINTENANCE_MODE=true' >> /var/www/backend-staging/current/.env"
    ssh deployer@server "pm2 restart backend-staging"
    
- name: Deploy
  run: ./deploy-staging.ps1
  
- name: Disable Maintenance Mode
  if: always()  # Run even if deployment fails
  run: |
    ssh deployer@server "sed -i '/MAINTENANCE_MODE/d' /var/www/backend-staging/current/.env"
    ssh deployer@server "pm2 restart backend-staging"
```

## Environment Variables Reference

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `MAINTENANCE_MODE` | boolean | `false` | Enables maintenance mode when `true` |

## Files Modified

- `backend/src/config/env.ts` - Added `MAINTENANCE_MODE` env variable
- `backend/src/middleware/maintenance.ts` - Middleware to check maintenance mode
- `backend/src/app.ts` - Integrated maintenance middleware
- `frontend/src/pages/MaintenancePage.tsx` - Maintenance page component
- `frontend/src/lib/api.ts` - API interceptor for 503 detection
- `frontend/src/app/router.tsx` - Added `/maintenance` route

