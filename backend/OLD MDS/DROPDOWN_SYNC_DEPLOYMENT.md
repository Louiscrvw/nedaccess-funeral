# Form Dropdown Sync - Deployment Integration

## Overview

The Funeral Cover form (and other forms) define dropdown options inline in their JSON files under `optionsCategories`. These need to be synced to the `dropdown_values` database table for the frontend to display them.

## Problem

Previously, the deployment process:
- ✅ Deployed form JSON files (`src/*.json`)
- ✅ Ran TypeORM migrations
- ❌ Did NOT sync form dropdown values to the database

This caused dropdowns to appear empty in the UI.

## Solution

Created `src/scripts/syncFormDropdowns.ts` that:
1. Reads form JSON files
2. Extracts `optionsCategories` sections
3. Syncs values to `dropdown_values` table (insert/update)

## Deployment Integration

### Automatic Sync on Deployment

The `deploy-staging.ps1` script now includes dropdown sync after migrations:

```bash
echo "[REMOTE] Running database migrations"
# ... TypeORM migrations ...

echo "[REMOTE] Syncing form dropdown values"
yarn sync:form-dropdowns || {
  echo "[REMOTE] ⚠️ Dropdown sync failed (non-fatal)"
}
```

**Location:** Line 182-185 in `backend/deploy-staging.ps1`

### What Happens During Deployment

```
1. Upload build.tgz containing:
   - dist/ (compiled code)
   - src/*.json (form definitions) ✅
   - package.json (includes sync script)
   
2. On server:
   - Extract archive
   - yarn install (installs ts-node)
   - Run TypeORM migrations
   - Run yarn sync:form-dropdowns ← NEW!
   - Restart PM2
   - Health check
```

## Manual Sync

If you need to sync dropdowns without full deployment:

```bash
# On server
ssh deployer@server
cd /var/www/backend-staging/current
yarn sync:form-dropdowns
```

## Local Development

### First Time Setup
```powershell
# From monorepo root
yarn sync:dropdowns

# OR from backend directory
cd backend
npx ts-node src/scripts/syncFormDropdowns.ts
```

### After Updating Form JSON
```powershell
# From monorepo root
yarn sync:dropdowns

# OR run the full data load
cd backend
npx ts-node src/scripts/loadAllProductsAndDropdowns.ts
```

**Note:** Due to yarn workspace configuration, use `npx ts-node` directly or the root-level `yarn sync:dropdowns` script.

## Affected Forms

The sync processes these forms:
- `Funeral Cover.json` ← Primary issue
- `PersonalLoan.json`
- `FuneralCover.json`
- `funeralcoverv2.json`
- `CASAACCOUNT.json`
- `OutgoingPaymentOrder.json`

## Dropdown Categories Synced

From Funeral Cover:
- `yes_no` (2 items)
- `children_count` (10 items)
- `extended_count` (4 items)
- `title` (5 items)
- `gender` (2 items)
- `marital_status` (6 items)
- `cover_amounts` (5 items)
- `cover_amounts_extended` (4 items)
- `account_types` (3 items)
- `deduction_dates` (6 items)
- `correspondence_preference` (2 items)
- `beneficiary_relationships` (11 items)

## Verification

After deployment, verify dropdowns are populated:

```sql
-- Check dropdown categories
SELECT category, COUNT(*) as count 
FROM dropdown_values 
WHERE category IN ('yes_no', 'title', 'gender', 'cover_amounts')
GROUP BY category 
ORDER BY category;

-- Expected results:
-- cover_amounts: 5
-- gender: 2
-- title: 5
-- yes_no: 2
```

Or use the verification script:
```bash
yarn verify:data
```

## Error Handling

The sync is marked as **non-fatal** in the deployment script:
- If sync fails, deployment continues
- Error is logged but doesn't block server restart
- Can be run manually if needed

## Troubleshooting

### Dropdowns still empty after deployment

1. Check if sync ran:
```bash
ssh deployer@server
pm2 logs backend-staging --lines 50 | grep "Syncing form"
```

2. Run sync manually:
```bash
cd /var/www/backend-staging/current
yarn sync:form-dropdowns
```

3. Check database:
```sql
SELECT DISTINCT category FROM dropdown_values ORDER BY category;
```

### Sync script fails

Common issues:
- Database connection error → Check `.env` file
- Form JSON parse error → Validate JSON syntax
- Permission issues → Check file ownership

## Future Considerations

### Adding New Forms

When adding a new form with `optionsCategories`:

1. Add form JSON file to `src/`
2. Update `syncFormDropdowns.ts` to include the new file:
```typescript
const formFiles = [
  'Funeral Cover.json',
  'YourNewForm.json',  // ← Add here
  // ...
];
```

3. Update `loadAllProductsAndDropdowns.ts` similarly

### Alternative: Migration-Based Approach

For critical dropdown data that must be present, consider creating a TypeORM migration:

```typescript
// Example migration
export class SeedFuneralCoverDropdowns1234567890 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Insert dropdown values
  }
}
```

However, the script-based approach is more flexible for evolving form definitions.

## Package.json Scripts

```json
{
  "scripts": {
    "sync:form-dropdowns": "ts-node src/scripts/syncFormDropdowns.ts",
    "load:all": "ts-node src/scripts/loadAllProductsAndDropdowns.ts"
  }
}
```

## Related Files

- `src/scripts/syncFormDropdowns.ts` - Main sync script
- `src/scripts/loadAllProductsAndDropdowns.ts` - Calls sync during load:all
- `deploy-staging.ps1` - Deployment script (includes sync)
- `src/Funeral Cover.json` - Form with dropdown definitions
- `src/entities/ops/DropdownValue.ts` - Database entity

## Status

✅ **Implemented and integrated into deployment**
- Created sync script
- Added to package.json
- Integrated into deploy-staging.ps1
- Integrated into load:all script

⏳ **Ready for deployment testing**
- Test on staging server
- Verify dropdowns populate
- Verify form functionality

📝 **Documentation complete**

