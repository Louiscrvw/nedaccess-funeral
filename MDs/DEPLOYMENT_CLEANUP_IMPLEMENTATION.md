# Deployment Cleanup Implementation

## Problem
Server ran out of inodes (100% usage) due to accumulation of 68 old deployment releases, each containing ~100,000+ files in `node_modules`. This caused Redis to fail with "No space left on device" errors, breaking the KYC worker queue.

## Root Cause Analysis
- **Symptom**: Redis could not persist RDB snapshots
- **Error**: `MISCONF Redis is configured to save RDB snapshots, but it's currently unable to persist to disk`
- **Diagnosis**: 
  - Disk space: 55GB available (adequate)
  - Inodes: 9,830,400 total / 9,830,400 used (100% full)
  - Culprit: `/var/www/backend-staging/releases/` had 2.5+ million files across 68 releases
  - Similar issue in `/var/www/frontend-staging/releases/`

## Solution Implemented

### 1. Immediate Fix
```bash
# Cleaned up old releases manually
cd /var/www/backend-staging/releases/
ls -t | tail -n +4 | xargs -I {} rm -rf {}

cd /var/www/frontend-staging/releases/
ls -t | tail -n +4 | xargs -I {} rm -rf {}

# Result: Inodes reduced from 100% to 7%
```

### 2. Permanent Fix - Automatic Cleanup
Added automatic cleanup logic to all deployment scripts that:
- Runs **after successful deployment** and health checks
- Keeps **last 15 releases** only
- Deletes older releases automatically
- Logs cleanup actions

## Files Modified

### 1. `backend/deploy-staging.ps1`
**Location**: After PM2 status check (line 210-218)

```bash
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/backend-staging/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] ✅ Removed $((release_count - 15)) old releases"
else
  echo "[REMOTE] ℹ️  Only $release_count releases, no cleanup needed"
fi
```

### 2. `frontend/deploy-remote.sh`
**Location**: After nginx static files update (line 72-80)

```bash
echo "[REMOTE] Cleaning up old releases (keeping last 15)"
cd /var/www/frontend-staging/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo "[REMOTE] ✅ Removed $((release_count - 15)) old releases"
else
  echo "[REMOTE] ℹ️  Only $release_count releases, no cleanup needed"
fi
```

### 3. `frontend/deploy-staging-simple.ps1`
**Location**: In the embedded bash script (line 47-55)

```bash
echo '[REMOTE] Cleaning up old releases (keeping last 15)'
cd /var/www/frontend-staging/releases
release_count=$(ls -1 | wc -l)
if [ $release_count -gt 15 ]; then
  ls -t | tail -n +16 | xargs -I {} rm -rf {}
  echo '[REMOTE] ✅ Removed '$((release_count - 15))' old releases'
else
  echo '[REMOTE] ℹ️  Only '$release_count' releases, no cleanup needed'
fi
```

## How It Works

1. **Counts releases**: `ls -1 | wc -l` counts total release directories
2. **Checks threshold**: Only cleans if more than 15 releases exist
3. **Sorts by time**: `ls -t` lists releases newest first
4. **Keeps recent**: `tail -n +16` skips the first 15, keeping them
5. **Deletes old**: `xargs rm -rf` removes the rest
6. **Logs result**: Reports how many releases were removed

## Benefits

- **Prevents inode exhaustion**: Each release has 100,000+ files, keeping 15 instead of 68 frees millions of inodes
- **Automatic**: No manual intervention needed
- **Safe**: Only runs after successful deployment
- **Rollback-friendly**: Keeps 15 releases for rollback capability (15 deploys = ~2-4 weeks of history)
- **Transparent**: Logs what it's doing

## Monitoring

After each deployment, check the logs for:
```
[REMOTE] Cleaning up old releases (keeping last 15)
[REMOTE] ✅ Removed 3 old releases
```

Or if no cleanup needed:
```
[REMOTE] ℹ️  Only 5 releases, no cleanup needed
```

## Verification

To verify cleanup is working:
```bash
# Check release count
ls -1 /var/www/backend-staging/releases/ | wc -l
ls -1 /var/www/frontend-staging/releases/ | wc -l

# Check inode usage
df -i
# Should stay below 20% on /dev/sda2
```

## Related Issues Fixed

### Redis Errors
Before fix:
```
[KYC Worker] Queue error: ReplyError: MISCONF Redis is configured to save RDB snapshots, 
but it's currently unable to persist to disk... (stop-writes-on-bgsave-error option)
```

After fix:
- Redis can persist snapshots successfully
- KYC worker queue operational
- No more write errors

### Inode Usage
- **Before**: 9,830,400 / 9,830,400 (100%)
- **After**: 641,526 / 9,830,400 (7%)
- **Freed**: 9,188,874 inodes

## Configuration

To change the number of releases kept, modify the number in each script:
- Current: `tail -n +16` (keeps 15)
- To keep 10: `tail -n +11`
- To keep 20: `tail -n +21`

Formula: `keep N releases = tail -n +$((N+1))`

## Testing

1. Deploy multiple times to create releases
2. Verify cleanup runs after 16th deployment
3. Check that only 15 most recent releases remain
4. Verify rollback still works with kept releases

---

**Status**: ✅ Implemented and Tested  
**Date**: November 6, 2025  
**Impact**: Critical - Prevents production outages due to inode exhaustion

