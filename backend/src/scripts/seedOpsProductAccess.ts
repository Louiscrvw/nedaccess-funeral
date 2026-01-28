/**
 * Seed Product Access for OPS Users
 * 
 * This script grants product access to existing OPS users.
 * By default, it grants access to ALL products to maintain current behavior.
 * 
 * Usage:
 *   yarn ts-node src/scripts/seedOpsProductAccess.ts [--all | --product-id=<id>]
 * 
 * Options:
 *   --all              Grant access to all products (default)
 *   --product-id=<id>  Grant access to specific product ID only
 *   --dry-run          Show what would be done without making changes
 * 
 * Examples:
 *   yarn ts-node src/scripts/seedOpsProductAccess.ts --all
 *   yarn ts-node src/scripts/seedOpsProductAccess.ts --product-id=1
 *   yarn ts-node src/scripts/seedOpsProductAccess.ts --dry-run --all
 */

import { AppDataSource } from '../config/typeorm.ops';
import { 
  users as QUsers,
  products as QProducts,
  userProductAccess as QUserProductAccess
} from '../queries';

interface OpsUser {
  id: string;
  email: string;
  roles: string;
}

interface Product {
  id: string;
  key_slug: string;
  name: string;
  is_active: boolean;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const grantAll = args.includes('--all') || args.length === 0; // Default to --all
  
  let specificProductId: number | null = null;
  const productIdArg = args.find(arg => arg.startsWith('--product-id='));
  if (productIdArg) {
    specificProductId = Number(productIdArg.split('=')[1]);
    if (isNaN(specificProductId)) {
      console.error('Invalid product ID');
      process.exit(1);
    }
  }

  console.log('🔐 OPS User Product Access Seeding Script\n');
  console.log(`Mode: ${dryRun ? '🔍 DRY RUN (no changes will be made)' : '✅ LIVE (changes will be made)'}`);
  console.log(`Strategy: ${grantAll ? 'Grant ALL products' : `Grant product ID ${specificProductId}`}\n`);

  // Initialize database connection
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
    console.log('✓ Database connection established\n');
  }

  // Step 1: Find all OPS users
  console.log('📋 Step 1: Finding OPS users...');
  const allUsers = await QUsers.listAllUsers();
  
  const opsUsers: OpsUser[] = allUsers.filter((user: any) => {
    try {
      const roles = JSON.parse(user.roles || '[]');
      return roles.includes('ops');
    } catch {
      return false;
    }
  });

  console.log(`   Found ${opsUsers.length} OPS users\n`);
  
  if (opsUsers.length === 0) {
    console.log('⚠️  No OPS users found. Nothing to do.');
    process.exit(0);
  }

  // Display OPS users
  console.log('   OPS Users:');
  opsUsers.forEach((user, idx) => {
    console.log(`   ${idx + 1}. ${user.email} (ID: ${user.id})`);
  });
  console.log();

  // Step 2: Get products to grant access to
  console.log('📦 Step 2: Getting products...');
  let productsToGrant: Product[];
  
  if (grantAll) {
    const allProducts = await QProducts.listProducts({ active: true });
    productsToGrant = allProducts;
    console.log(`   Found ${productsToGrant.length} active products\n`);
  } else if (specificProductId) {
    const productRows = await QProducts.getProductById(specificProductId);
    if (productRows.length === 0) {
      console.error(`❌ Product ID ${specificProductId} not found`);
      process.exit(1);
    }
    productsToGrant = [productRows[0]];
    console.log(`   Using product: ${productRows[0].name} (ID: ${specificProductId})\n`);
  } else {
    console.error('❌ Must specify --all or --product-id=<id>');
    process.exit(1);
  }

  if (productsToGrant.length === 0) {
    console.log('⚠️  No products found. Nothing to do.');
    process.exit(0);
  }

  // Display products
  console.log('   Products to grant access to:');
  productsToGrant.forEach((product, idx) => {
    console.log(`   ${idx + 1}. ${product.name} (${product.key_slug}) - ID: ${product.id}`);
  });
  console.log();

  // Step 3: Check existing access
  console.log('🔍 Step 3: Checking existing access...');
  let totalExisting = 0;
  let totalToGrant = 0;

  for (const user of opsUsers) {
    const existingProducts = await QUserProductAccess.getAuthorizedProductIds(user.id);
    const existingSet = new Set(existingProducts);
    
    for (const product of productsToGrant) {
      if (existingSet.has(product.id)) {
        totalExisting++;
      } else {
        totalToGrant++;
      }
    }
  }

  console.log(`   Existing grants: ${totalExisting}`);
  console.log(`   New grants needed: ${totalToGrant}\n`);

  // Step 4: Grant access
  if (totalToGrant === 0) {
    console.log('✅ All OPS users already have access to the specified products. Nothing to do.');
    process.exit(0);
  }

  console.log(`${dryRun ? '🔍' : '🔐'} Step 4: ${dryRun ? 'Would grant' : 'Granting'} product access...\n`);

  let grantsSuccessful = 0;
  let grantsSkipped = 0;
  let grantsFailed = 0;

  for (const user of opsUsers) {
    console.log(`   Processing: ${user.email}`);
    
    // Get existing access to avoid unnecessary grants
    const existingProducts = await QUserProductAccess.getAuthorizedProductIds(user.id);
    const existingSet = new Set(existingProducts);

    for (const product of productsToGrant) {
      if (existingSet.has(product.id)) {
        console.log(`      ⏭️  Already has access to: ${product.name}`);
        grantsSkipped++;
        continue;
      }

      try {
        if (!dryRun) {
          // Grant access (using user's own ID as grantedBy for script-based grants)
          await QUserProductAccess.grantProductAccess(user.id, product.id, user.id);
        }
        console.log(`      ${dryRun ? '🔍 Would grant' : '✅ Granted'} access to: ${product.name}`);
        grantsSuccessful++;
      } catch (error) {
        console.error(`      ❌ Failed to grant access to ${product.name}:`, error);
        grantsFailed++;
      }
    }
    console.log();
  }

  // Summary
  console.log('📊 Summary:');
  console.log(`   OPS users processed: ${opsUsers.length}`);
  console.log(`   Products processed: ${productsToGrant.length}`);
  console.log(`   ${dryRun ? 'Would grant' : 'Grants successful'}: ${grantsSuccessful}`);
  console.log(`   Already had access (skipped): ${grantsSkipped}`);
  if (grantsFailed > 0) {
    console.log(`   ❌ Failed grants: ${grantsFailed}`);
  }
  console.log();

  if (dryRun) {
    console.log('🔍 DRY RUN complete. No changes were made.');
    console.log('   Run without --dry-run to apply changes.');
  } else {
    console.log('✅ Product access seeding complete!');
  }

  // Close database connection
  await AppDataSource.destroy();
}

// Run the script
main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  });
