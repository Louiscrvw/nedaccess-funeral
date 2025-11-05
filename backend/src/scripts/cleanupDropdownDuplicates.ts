import { AppDataSource } from '../config/typeorm.ops';

async function findDuplicates() {
  console.log('🔍 Searching for duplicates in dropdown_values...\n');
  
  const duplicates = await AppDataSource.query(`
    SELECT 
      category, 
      value, 
      COUNT(*) as count,
      STRING_AGG(CAST(id AS VARCHAR), ', ') as ids
    FROM dropdown_values
    GROUP BY category, value
    HAVING COUNT(*) > 1
    ORDER BY category, value
  `);

  if (duplicates.length === 0) {
    console.log('✅ No duplicates found!');
    return [];
  }

  console.log(`Found ${duplicates.length} duplicate entries:\n`);
  duplicates.forEach((dup: any) => {
    console.log(`  ${dup.category}:${dup.value} - ${dup.count} copies (IDs: ${dup.ids})`);
  });

  return duplicates;
}

async function removeDuplicates() {
  console.log('\n🧹 Starting duplicate cleanup...\n');

  // Find all duplicates
  const duplicates = await AppDataSource.query(`
    SELECT 
      category, 
      value,
      MIN(id) as keep_id,
      COUNT(*) as total_count
    FROM dropdown_values
    GROUP BY category, value
    HAVING COUNT(*) > 1
  `);

  if (duplicates.length === 0) {
    console.log('✅ No duplicates to remove!');
    return { removed: 0, kept: 0 };
  }

  let totalRemoved = 0;
  let totalKept = 0;

  for (const dup of duplicates) {
    const keepId = dup.keep_id;
    const category = dup.category;
    const value = dup.value;
    
    console.log(`Processing: ${category}:${value}`);
    
    // Get all IDs for this duplicate
    const allRecords = await AppDataSource.query(
      'SELECT id, label, sort_order, is_active FROM dropdown_values WHERE category=@0 AND value=@1 ORDER BY id',
      [category, value]
    );

    console.log(`  Found ${allRecords.length} records - keeping ID ${keepId}`);
    
    // Keep the first one (oldest), delete the rest
    for (let i = 1; i < allRecords.length; i++) {
      await AppDataSource.query(
        'DELETE FROM dropdown_values WHERE id=@0',
        [allRecords[i].id]
      );
      console.log(`  ❌ Deleted duplicate ID ${allRecords[i].id}`);
      totalRemoved++;
    }
    
    console.log(`  ✅ Kept ID ${keepId}\n`);
    totalKept++;
  }

  return { removed: totalRemoved, kept: totalKept };
}

async function verifyCleanup() {
  console.log('\n🔍 Verifying cleanup...\n');
  
  const duplicates = await AppDataSource.query(`
    SELECT 
      category, 
      value, 
      COUNT(*) as count
    FROM dropdown_values
    GROUP BY category, value
    HAVING COUNT(*) > 1
  `);

  if (duplicates.length === 0) {
    console.log('✅ Verification passed: No duplicates remain!');
    return true;
  }

  console.log(`❌ Verification failed: ${duplicates.length} duplicates still exist`);
  return false;
}

async function showStats() {
  const totalRecords = await AppDataSource.query(
    'SELECT COUNT(*) as count FROM dropdown_values'
  );
  
  const totalCategories = await AppDataSource.query(
    'SELECT COUNT(DISTINCT category) as count FROM dropdown_values'
  );
  
  console.log('\n📊 Database Statistics:');
  console.log(`   Total records: ${totalRecords[0].count}`);
  console.log(`   Total categories: ${totalCategories[0].count}`);
}

async function main(): Promise<void> {
  console.log('='.repeat(60));
  console.log('🔧 Dropdown Duplicates Cleanup Tool');
  console.log('='.repeat(60));
  console.log();

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // Show initial stats
    await showStats();
    console.log();

    // Find duplicates
    const duplicates = await findDuplicates();
    
    if (duplicates.length === 0) {
      await AppDataSource.destroy();
      process.exit(0);
    }

    // Confirm before deletion
    console.log('\n⚠️  About to remove duplicate entries (keeping the oldest record for each)');
    console.log('   This will delete', duplicates.reduce((sum: number, d: any) => sum + (d.count - 1), 0), 'duplicate records');
    
    // Remove duplicates
    const { removed, kept } = await removeDuplicates();
    
    console.log('\n' + '='.repeat(60));
    console.log('📋 Cleanup Summary:');
    console.log(`   Unique entries processed: ${kept}`);
    console.log(`   Duplicate records removed: ${removed}`);
    console.log('='.repeat(60));

    // Verify
    await verifyCleanup();
    
    // Show final stats
    await showStats();

  } catch (error) {
    console.error('❌ Error during cleanup:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

// Run as standalone script
if (require.main === module) {
  main().then(() => {
    console.log('\n🎉 Duplicate cleanup completed successfully!\n');
    process.exit(0);
  }).catch((error) => {
    console.error('\n💥 Duplicate cleanup failed:', error);
    process.exit(1);
  });
}

