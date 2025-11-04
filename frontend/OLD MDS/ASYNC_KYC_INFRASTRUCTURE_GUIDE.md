# Async KYC Infrastructure Setup Guide

This guide provides step-by-step instructions for setting up the infrastructure required for asynchronous KYC processing.

## Overview

The async KYC system requires:
1. **Redis** - Message broker for Bull queue
2. **Worker Process** - Separate process to handle queued jobs
3. **Environment Variables** - Configuration for queue and retry behavior

## Phase 1: Redis Installation

### Option A: Install Redis Locally (Development/Staging)

#### Windows (via WSL2)
```powershell
# Install WSL2 if not already installed
wsl --install

# Inside WSL2
sudo apt update
sudo apt install redis-server

# Start Redis
sudo service redis-server start

# Verify installation
redis-cli ping
# Should return: PONG
```

#### Linux (Ubuntu/Debian)
```bash
sudo apt update
sudo apt install redis-server

# Enable and start Redis
sudo systemctl enable redis-server
sudo systemctl start redis-server

# Verify installation
redis-cli ping
# Should return: PONG
```

#### macOS
```bash
brew install redis

# Start Redis
brew services start redis

# Verify installation
redis-cli ping
# Should return: PONG
```

### Option B: Use Managed Redis Service (Production)

#### AWS ElastiCache
```bash
# Via AWS Console:
# 1. Go to ElastiCache
# 2. Create Redis cluster
# 3. Choose instance type (cache.t3.micro for staging, larger for production)
# 4. Note the connection endpoint

# Connection string format:
# redis://your-cluster.cache.amazonaws.com:6379
```

#### Redis Cloud (Managed SaaS)
```bash
# 1. Sign up at https://redis.com/try-free/
# 2. Create a new database
# 3. Copy the connection string

# Connection string format:
# redis://username:password@host:port
```

#### Azure Cache for Redis
```bash
# Via Azure Portal:
# 1. Create new "Azure Cache for Redis" resource
# 2. Choose tier (Basic for staging, Standard/Premium for production)
# 3. Copy the connection string from "Access keys" section

# Connection string format:
# redis://:password@hostname:port
```

## Phase 2: Environment Configuration

### Update `.env` File

Add the following variables to your `.env` file:

```bash
# Redis Configuration
REDIS_URL=redis://localhost:6379
# For production with authentication:
# REDIS_URL=redis://:password@hostname:port
# For Redis Cloud:
# REDIS_URL=redis://username:password@host:port

# KYC Queue Configuration
KYC_JOB_TIMEOUT=300000       # 5 minutes (in milliseconds)
KYC_RETRY_DELAY_BASE=5000    # 5 seconds base delay for retries (in milliseconds)

# Email Configuration (ensure these are set)
SENDGRID_API_KEY=your_sendgrid_api_key_here
SENDGRID_FROM_EMAIL=noreply@nedaccess.today
SENDGRID_FROM_NAME=NedAccess

# Frontend URL (for email links)
FRONTEND_URL=https://nedaccess.today-ww.net
FRONTEND_ORIGIN=https://nedaccess.today-ww.net
```

### Verify Configuration

```bash
# Test Redis connection
redis-cli -u $REDIS_URL ping
# Should return: PONG

# Or with password:
redis-cli -u redis://:password@hostname:port ping
```

## Phase 3: PM2 Worker Configuration

### Update `ecosystem.config.js`

Add the worker process to your PM2 configuration:

```javascript
module.exports = {
  apps: [
    // Existing backend application
    {
      name: 'backend-staging',
      script: './dist/server.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: 4001,
        HOST: '0.0.0.0',
        // ... other env vars loaded from .env
      }
    },
    
    // NEW: KYC Worker Process
    {
      name: 'kyc-worker-staging',
      script: './dist/workers/kycWorker.js',
      instances: 2,  // Run 2 worker instances for redundancy
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production',
        // Worker uses same DB and Redis as backend
        // Ensure .env is loaded or copy all necessary env vars here
      },
      // Restart policy
      min_uptime: '10s',
      max_restarts: 10,
      autorestart: true,
      // Logging
      error_file: '/home/deployer/.pm2/logs/kyc-worker-staging-error.log',
      out_file: '/home/deployer/.pm2/logs/kyc-worker-staging-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      // Memory management
      max_memory_restart: '500M'
    }
  ]
};
```

### Deploy and Start Workers

```bash
# SSH into server
ssh deployer@nedaccess.today-ww.net

# Navigate to project directory
cd /var/www/backend-staging/current

# Start the worker (if not already running)
pm2 start ecosystem.config.js --only kyc-worker-staging

# Or restart all processes
pm2 restart ecosystem.config.js

# Save PM2 configuration
pm2 save

# View status
pm2 status

# Expected output:
# ┌────┬─────────────────────┬─────────┬─────────┬──────┬──────────┐
# │ id │ name                │ mode    │ status  │ cpu  │ memory   │
# ├────┼─────────────────────┼─────────┼─────────┼──────┼──────────┤
# │ 0  │ backend-staging     │ fork    │ online  │ 0%   │ 145 MB   │
# │ 1  │ kyc-worker-staging  │ cluster │ online  │ 0%   │ 120 MB   │
# │ 2  │ kyc-worker-staging  │ cluster │ online  │ 0%   │ 118 MB   │
# └────┴─────────────────────┴─────────┴─────────┴──────┴──────────┘
```

## Phase 4: Monitoring and Verification

### Check Worker Logs

```bash
# View worker logs in real-time
pm2 logs kyc-worker-staging

# View specific error logs
pm2 logs kyc-worker-staging --err

# View last 100 lines
pm2 logs kyc-worker-staging --lines 100

# Expected output:
# [KYC Worker] Started and listening for jobs
# [KYC Worker] Retry policy: 3 attempts with exponential backoff (5s, 15s, 45s)
```

### Monitor Queue

Create a simple monitoring script:

```javascript
// scripts/monitor-queue.js
const { kycQueue } = require('../dist/config/queue');

async function monitorQueue() {
  const waiting = await kycQueue.getWaitingCount();
  const active = await kycQueue.getActiveCount();
  const completed = await kycQueue.getCompletedCount();
  const failed = await kycQueue.getFailedCount();
  const delayed = await kycQueue.getDelayedCount();
  
  console.log('KYC Queue Status:');
  console.log(`  Waiting: ${waiting}`);
  console.log(`  Active: ${active}`);
  console.log(`  Completed: ${completed}`);
  console.log(`  Failed: ${failed}`);
  console.log(`  Delayed: ${delayed}`);
  
  // Get failed jobs for investigation
  if (failed > 0) {
    const failedJobs = await kycQueue.getFailed();
    console.log('\nFailed Jobs:');
    failedJobs.forEach(job => {
      console.log(`  Job ${job.id}: ${job.failedReason}`);
      console.log(`    Session: ${job.data.kycSessionId}`);
      console.log(`    Attempts: ${job.attemptsMade}`);
    });
  }
  
  process.exit(0);
}

monitorQueue().catch(console.error);
```

Run monitoring:
```bash
node dist/scripts/monitor-queue.js
```

### Health Checks

Add to your main application's health endpoint:

```typescript
// src/routes/health.ts or similar
router.get('/healthz', async (req, res) => {
  const health: any = {
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  };
  
  try {
    // Check Redis connection
    const { kycQueue } = await import('../config/queue');
    const waiting = await kycQueue.getWaitingCount();
    const active = await kycQueue.getActiveCount();
    
    health.queue = {
      status: 'connected',
      waiting,
      active
    };
  } catch (err) {
    health.queue = {
      status: 'error',
      error: (err as Error).message
    };
    health.status = 'degraded';
  }
  
  res.json(health);
});
```

## Phase 5: Testing

### Manual Testing

1. **Submit a KYC verification:**
```bash
curl -X POST https://nedaccess.today-ww.net/api/kyc/sessions/14/run \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json"

# Expected response:
# {
#   "message": "KYC verification queued for processing",
#   "kycSessionId": 14,
#   "jobId": "12345",
#   "status": "PROCESSING"
# }
```

2. **Check worker logs:**
```bash
pm2 logs kyc-worker-staging --lines 50

# Expected output:
# [KYC Worker] Job 12345 started processing (session 14, attempt 1)
# [KYC Job] Processing session 14 for user 42
# [KYC Job] Session 14 marked as PROCESSING
# ...
# [KYC Job] Session 14 completed with status: PASSED
# [KYC Worker] Job 12345 completed successfully
```

3. **Poll for status:**
```bash
curl https://nedaccess.today-ww.net/api/kyc/sessions/14/status \
  -H "Authorization: Bearer YOUR_TOKEN"

# Expected response:
# {
#   "status": "PASSED",
#   "processedAt": "2025-10-25T12:30:45Z",
#   "completed": true,
#   "result": { ... }
# }
```

4. **Check email:**
- User should receive email notification with result

### Load Testing

Test concurrent job processing:

```bash
# Use Apache Bench or similar
ab -n 50 -c 10 -H "Authorization: Bearer TOKEN" \
   -p kyc_request.json \
   https://nedaccess.today-ww.net/api/kyc/sessions/ID/run
```

Monitor worker performance:
```bash
pm2 monit
```

## Phase 6: Production Deployment

### Pre-Deployment Checklist

- [ ] Redis installed and accessible
- [ ] `.env` file updated with production values
- [ ] `ecosystem.config.js` includes worker configuration
- [ ] Email service (SendGrid) configured and tested
- [ ] Frontend updated with polling logic
- [ ] Health check endpoint includes queue status
- [ ] Monitoring script created
- [ ] Backup and rollback plan prepared

### Deployment Steps

```bash
# 1. Deploy backend code
./deploy-staging.ps1  # Or your deployment script

# 2. Verify backend is running
curl https://nedaccess.today-ww.net/api/healthz

# 3. Start workers
ssh deployer@nedaccess.today-ww.net
cd /var/www/backend-staging/current
pm2 start ecosystem.config.js --only kyc-worker-staging
pm2 save

# 4. Verify workers are running
pm2 status
pm2 logs kyc-worker-staging

# 5. Test with a real KYC submission
# (Use staging environment first!)

# 6. Monitor for 24 hours
watch -n 60 'pm2 status && node dist/scripts/monitor-queue.js'
```

### Rollback Plan

If issues occur:

```bash
# 1. Stop workers
pm2 stop kyc-worker-staging

# 2. Revert backend code
cd /var/www/backend-staging/releases
rm current
ln -s PREVIOUS_RELEASE_TIMESTAMP current
cd current
pm2 restart backend-staging

# 3. Clear failed jobs from queue
redis-cli -u $REDIS_URL
> DEL bull:kyc-processing:failed
> DEL bull:kyc-processing:active
> DEL bull:kyc-processing:wait

# 4. Update any sessions stuck in PROCESSING
# SQL:
# UPDATE kyc_sessions 
# SET status='CREATED', processed_at=NULL 
# WHERE status='PROCESSING';
```

## Troubleshooting

### Worker Not Processing Jobs

**Check 1: Worker is running**
```bash
pm2 status
# Ensure kyc-worker-staging shows "online"
```

**Check 2: Redis connection**
```bash
pm2 logs kyc-worker-staging --err
# Look for "Redis connection error" or similar
```

**Check 3: Queue has jobs**
```bash
redis-cli -u $REDIS_URL
> LLEN bull:kyc-processing:wait
# Should show number of waiting jobs
```

### Jobs Failing Repeatedly

**View failed jobs:**
```bash
node dist/scripts/monitor-queue.js
```

**Inspect specific job:**
```javascript
// In node REPL
const { kycQueue } = require('./dist/config/queue');
kycQueue.getJob('12345').then(job => {
  console.log('Job data:', job.data);
  console.log('Failed reason:', job.failedReason);
  console.log('Stack trace:', job.stacktrace);
});
```

### High Memory Usage

**Check worker memory:**
```bash
pm2 describe kyc-worker-staging
```

**Restart workers if needed:**
```bash
pm2 restart kyc-worker-staging
```

**Adjust max memory in ecosystem.config.js:**
```javascript
{
  name: 'kyc-worker-staging',
  max_memory_restart: '1G' // Increase if needed
}
```

### Redis Connection Issues

**Test connection:**
```bash
redis-cli -u $REDIS_URL ping
```

**Check Redis memory:**
```bash
redis-cli -u $REDIS_URL INFO memory
```

**Clear old jobs if needed:**
```bash
redis-cli -u $REDIS_URL
> SCAN 0 MATCH bull:kyc-processing:completed* COUNT 1000
> # Then DEL the keys if too many
```

## Monitoring Best Practices

1. **Set up alerts** for:
   - Worker process down
   - High queue wait time (>100 jobs waiting)
   - High failure rate (>10% of jobs failing)
   - Redis connection errors

2. **Daily checks**:
   - Review failed jobs log
   - Check worker memory usage
   - Monitor queue depth
   - Verify email delivery

3. **Weekly maintenance**:
   - Clean up old completed jobs
   - Review and optimize slow jobs
   - Update documentation based on issues

## Security Considerations

1. **Redis Authentication:**
```bash
# In production, always use password authentication
REDIS_URL=redis://:strong_password@hostname:port
```

2. **Network Security:**
   - Redis should not be publicly accessible
   - Use VPC/private networking in cloud environments
   - Configure firewall rules to allow only backend/worker access

3. **Secrets Management:**
   - Never commit `.env` with real credentials
   - Use environment-specific `.env` files
   - Consider using AWS Secrets Manager or similar

## Support and Resources

- **Redis Documentation**: https://redis.io/documentation
- **Bull Queue Documentation**: https://github.com/OptimalBits/bull
- **PM2 Documentation**: https://pm2.keymetrics.io/docs/
- **Internal Support**: Contact backend team

---

**Last Updated**: October 25, 2025
**Maintained By**: Backend Team

