# Production Rollback Procedure

How to roll back to a previous build if a production deployment fails or introduces issues.

> ⚠️ This document reflects the **actual** behavior of `backend/deploy-production.ps1` and
> `frontend/deploy-production.ps1` (timestamped releases + symlink activation). Older docs
> (`MDs/PRODUCTION_DEPLOYMENT_GUIDE.md`, `MDs/PROD_QUICK_REFERENCE.md`) describe a different,
> outdated git-tag-based rollback (`deploy-production.sh v1.0.0`) that does not match the
> current scripts — do not follow those for rollback.

## How deployments work

Both production deploy scripts use a **timestamped releases + symlink** pattern (see
`docs/DEPLOYMENT_PATTERN.md` for the full design):

```
/var/www/backend-production/
├── releases/
│   ├── 20260710080000/
│   ├── 20260711093000/
│   └── 20260712210500/   ← current symlink points here after latest deploy
├── current → releases/20260712210500
└── shared/.env
```

Each deploy creates a **new** timestamped folder under `releases/`, extracts the build into
it, then atomically re-points the `current` symlink (`ln -sfn`) to it before restarting PM2.
Old releases are pruned, keeping the last 15.

Because each release directory has its own `node_modules` (installed at deploy time), rolling
back is just a symlink swap + PM2 restart — no rebuild needed, as long as the previous release
is still on disk.

## Backend rollback

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62

cd /var/www/backend-production/releases
ls -lt                                   # find the previous (working) timestamp

ln -sfn /var/www/backend-production/releases/<PREV_TS> /var/www/backend-production/current
cd /var/www/backend-production/current

pm2 restart backend-production ocr-worker-production textract-polling-worker-production kyc-worker-production credit-check-worker-production
pm2 save

curl -s http://127.0.0.1:4000/healthz     # verify it's healthy
pm2 status
```

App names come from `backend/ecosystem.production.config.js`:
`backend-production`, `ocr-worker-production`, `textract-polling-worker-production`,
`kyc-worker-production`, `credit-check-worker-production`.

**Migration caveat:** if the failed deploy ran a new DB migration, rolling back the code does
**not** undo the schema change. Check migration history for `dist/config/typeorm.ops.js` /
`typeorm.logs.js` before rolling back — you may need to manually revert the migration or
confirm the previous code version is compatible with the new schema.

## Frontend rollback

Slightly different because nginx serves a **synced copy** of `dist/`, not the symlink
directly:

```bash
ssh -i $HOME\.ssh\id_ed25519_prod nedaccessprodww1@102.218.213.62

cd /var/www/frontend-production/releases
ls -lt                                    # find previous timestamp

ln -sfn /var/www/frontend-production/releases/<PREV_TS> /var/www/frontend-production/current

# Re-sync the OLD dist to the nginx static root
rsync -a --delete /var/www/frontend-production/current/dist/ /var/www/nedaccess.today.com.na/frontend/dist/

pm2 restart frontend-production
pm2 save
pm2 status
```

## Verifying after rollback

```bash
pm2 status
curl -s http://127.0.0.1:4000/healthz          # backend
curl -I http://127.0.0.1:3000                  # frontend
curl -I https://nedaccess.today.com.na         # public, through nginx
pm2 logs backend-production --lines 30
```

## Known gaps

- **No `rollback-production.ps1` script exists yet.** This is currently a manual SSH
  procedure. Consider scripting it (symlink swap + PM2 restart + health check) if rollbacks
  become frequent.
- **Only the last 15 releases are retained** on the server, so rollback is only possible to
  whatever timestamped folder still exists under `releases/`.
- **Rolling back does not roll back the database.** Always check for migrations run by the
  deploy you're reverting before assuming a straight code rollback is safe.
