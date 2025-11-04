# Deployment Guide

This guide covers deploying the NedAccess monorepo to staging and production environments.

## Overview

The NedAccess monorepo contains two independently deployable workspaces:
- **Backend** (`@nedaccess/backend`): Node.js/Express API server
- **Frontend** (`@nedaccess/frontend`): React/Vite static application

Both can be deployed independently or together depending on your deployment strategy.

## Prerequisites

- Node.js 20+
- Yarn 4+ (via Corepack)
- SSH access to deployment servers
- PM2 installed on target servers (for backend)
- Nginx or similar web server (for frontend)

## Monorepo Deployment Strategies

### Strategy 1: Independent Deployments (Recommended)

Deploy backend and frontend separately using their existing deployment scripts:

**Backend:**
```powershell
cd backend
.\deploy-staging.ps1
```

**Frontend:**
```powershell
cd frontend
.\deploy-staging.ps1
```

### Strategy 2: Unified Build, Independent Deploy

Build both workspaces from root, then deploy separately:

```powershell
# From repository root
corepack yarn install
corepack yarn build:all

# Deploy backend
cd backend
.\deploy-staging.ps1

# Deploy frontend
cd frontend
.\deploy-staging.ps1
```

### Strategy 3: Monorepo-Aware Deployment (Future)

A single deployment script that handles both workspaces:
- Builds both from root
- Archives both
- Deploys to respective servers
- Performs health checks

*This strategy is not yet implemented but can be added in the future.*

## Backend Deployment

### Environment Setup

The backend requires two SQL Server databases and various environment variables. See `docs/backend/README.md` for full details.

Key environment variables:
- `PORT`: Server port (default: 3000)
- `NODE_ENV`: Environment (development/production)
- `OPS_DB_*`: Operations database connection
- `LOGS_DB_*`: Logs database connection
- `JWT_SECRET`: Authentication secret
- `FRONTEND_ORIGIN`: CORS configuration
- AWS credentials (optional, for Textract/Rekognition/S3)

### Deployment Process

1. **Build locally:**
   ```powershell
   cd backend
   corepack yarn install --immutable
   corepack yarn build
   ```

2. **Package for deployment:**
   ```powershell
   tar -czf build.tgz ecosystem.config.js .yarnrc.yml package.json yarn.lock dist .env
   ```

3. **Upload and deploy:**
   - SCP archive to server
   - Extract to timestamped release directory
   - Update symlink to new release
   - Install dependencies: `corepack yarn install --immutable`
   - Restart PM2: `pm2 restart nedaccess-backend-staging`

4. **Health check:**
   ```bash
   curl http://localhost:PORT/healthz
   curl http://localhost:PORT/readyz
   ```

### PM2 Configuration

Ensure `ecosystem.config.js` includes:
- `HOST: '0.0.0.0'` (for external access)
- `NODE_ENV: 'production'`
- Proper port configuration
- Script: `node dist/server.js`

See `backend/ecosystem.config.js` for reference.

### Rollback

```bash
ssh deployer@server
cd /var/www/backend-staging
rm -f current
ln -s releases/PREVIOUS_TIMESTAMP current
pm2 restart nedaccess-backend-staging
```

## Frontend Deployment

### Environment Setup

The frontend uses environment variables at build time:
- `VITE_API_BASE_URL`: Backend API URL

Create `.env.production`:
```bash
VITE_API_BASE_URL=https://api.nedaccess.example.com
```

### Deployment Process

1. **Build locally:**
   ```powershell
   cd frontend
   corepack yarn install --immutable
   corepack yarn build
   ```

2. **Deploy static files:**
   - Upload `dist/` contents to web server
   - Configure Nginx/Apache to serve static files
   - Set up SPA routing (all routes → `index.html`)

3. **Nginx configuration example:**
   ```nginx
   server {
       listen 80;
       server_name nedaccess.example.com;
       root /var/www/frontend/current/dist;
       index index.html;
       
       location / {
           try_files $uri $uri/ /index.html;
       }
       
       location /api {
           proxy_pass http://localhost:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
       }
   }
   ```

### Rollback

```bash
ssh deployer@server
cd /var/www/frontend
rm -f current
ln -s releases/PREVIOUS_TIMESTAMP current
```

## Database Migrations

Run migrations before deploying new backend versions:

```powershell
cd backend
corepack yarn migrate:ops
corepack yarn migrate:logs
```

In production, consider:
- Running migrations manually in a maintenance window
- Using transaction-based migrations for rollback safety
- Testing migrations on staging first

## Monitoring

### Backend

**PM2 monitoring:**
```bash
pm2 status
pm2 logs nedaccess-backend-staging
pm2 monit
```

**Health endpoints:**
- `/healthz`: Process liveness
- `/readyz`: Database connectivity

### Frontend

Monitor via:
- Nginx access/error logs
- Browser console errors
- Application analytics

## Common Issues

### Backend

**Issue: CORS errors**
- Check `FRONTEND_ORIGIN` environment variable
- Verify origin in request headers
- Review CORS debug logs

**Issue: Database connection failures**
- Verify SQL Server is accessible
- Check firewall rules (port 1433)
- Validate credentials in `.env`

**Issue: PM2 not binding to external interface**
- Ensure `HOST: '0.0.0.0'` in `ecosystem.config.js`
- Check `ss -tlnp | grep PORT` shows `0.0.0.0:PORT`

### Frontend

**Issue: API calls failing**
- Check `VITE_API_BASE_URL` at build time
- Verify backend is accessible from frontend server
- Check browser console for CORS errors

**Issue: Routes return 404**
- Configure web server for SPA routing
- All routes should serve `index.html`

## Security Checklist

- [ ] Environment files (`.env`) are not committed
- [ ] SSH keys are properly secured
- [ ] SQL Server uses strong passwords
- [ ] JWT_SECRET is randomized and secure
- [ ] HTTPS is configured in production
- [ ] CORS is properly restricted to known origins
- [ ] Rate limiting is enabled
- [ ] Security headers (Helmet) are active

## Deployment Scripts Reference

### Backend Scripts

Located in `backend/`:
- `deploy-staging.ps1`: Full staging deployment
- `deploy-staging-safe.ps1`: Staging deployment with extra safety checks
- `fix-aws-credentials.ps1`: AWS credentials troubleshooting

### Frontend Scripts

Located in `frontend/`:
- `deploy-staging.ps1`: Full staging deployment
- `deploy-staging-simple.ps1`: Simplified deployment
- `deploy-remote.sh`: Remote deployment helper

## Next Steps

For detailed backend setup, see `docs/backend/README.md`

For detailed frontend setup, see `docs/frontend/README.md`

For troubleshooting, check workspace-specific documentation and logs.
