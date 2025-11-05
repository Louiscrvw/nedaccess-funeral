import { AppDataSource } from '../config/typeorm.ops';

interface DuplicateEntry {
  category: string;
  label: string;
  count: number;
  records: Array<{ id: string; value: string; sort_order: number }>;
}

async function findSemanticDuplicates(): Promise<DuplicateEntry[]> {
  console.log('🔍 Searching for semantic duplicates (same label in same category)...\n');
  
  // Find entries with same category + label
  const duplicateLabels = await AppDataSource.query(`
    SELECT 
      category, 
      label, 
      COUNT(*) as count
    FROM dropdown_values
    GROUP BY category, label
    HAVING COUNT(*) > 1
    ORDER BY category, label
  `);

  const result: DuplicateEntry[] = [];

  for (const dup of duplicateLabels) {
    const records = await AppDataSource.query(
      'SELECT id, value, sort_order FROM dropdown_values WHERE category=@0 AND label=@1 ORDER BY id',
      [dup.category, dup.label]
    );

    result.push({
      category: dup.category,
      label: dup.label,
      count: dup.count,
      records
    });
  }

  return result;
}

function choosePreferredRecord(records: Array<{ id: string; value: string; sort_order: number }>) {
  // Preference rules:
  // 1. Longer value (e.g., "Single" over "S")
  // 2. Alphabetic over abbreviations
  // 3. Lower ID (older entry)
  
  const sorted = [...records].sort((a, b) => {
    // Prefer longer values
    if (a.value.length !== b.value.length) {
      return b.value.length - a.value.length;
    }
    // Prefer values without special characters
    const aLetters = (a.value.match(/[a-zA-Z]/g) || []).length;
    const bLetters = (b.value.match(/[a-zA-Z]/g) || []).length;
    if (aLetters !== bLetters) {
      return bLetters - aLetters;
    }
    // Prefer lower ID (older)
    return parseInt(a.id) - parseInt(b.id);
  });

  return sorted[0];
}

async function removeSemanticDuplicates() {
  const duplicates = await findSemanticDuplicates();

  if (duplicates.length === 0) {
    console.log('✅ No semantic duplicates found!');
    return { removed: 0, kept: 0 };
  }

  console.log(`Found ${duplicates.length} semantic duplicate groups:\n`);
  
  let totalRemoved = 0;
  let totalKept = 0;

  for (const dup of duplicates) {
    console.log(`\n📦 ${dup.category}:"${dup.label}" (${dup.count} entries)`);
    
    // Show all records
    dup.records.forEach((r) => {
      console.log(`   ID ${r.id}: value="${r.value}"`);
    });

    // Choose which to keep
    const preferred = choosePreferredRecord(dup.records);
    if (!preferred) {
      console.log(`   ⚠️  Skipping - no preferred record found`);
      continue;
    }
    console.log(`   ✅ Keeping: ID ${preferred.id} value="${preferred.value}"`);

    // Delete the others
    for (const record of dup.records) {
      if (record.id !== preferred.id) {
        await AppDataSource.query('DELETE FROM dropdown_values WHERE id=@0', [record.id]);
        console.log(`   ❌ Deleted: ID ${record.id} value="${record.value}"`);
        totalRemoved++;
      }
    }

    totalKept++;
  }

  return { removed: totalRemoved, kept: totalKept };
}

async function main(): Promise<void> {
  console.log('='.repeat(80));
  console.log('🧹 Semantic Duplicates Cleanup');
  console.log('='.repeat(80));
  console.log('This script removes entries with the same label in the same category');
  console.log('Keeps the most descriptive value (e.g., "Single" over "S")');
  console.log('='.repeat(80));
  console.log();

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    const { removed, kept } = await removeSemanticDuplicates();

    console.log('\n' + '='.repeat(80));
    console.log('📋 Cleanup Summary:');
    console.log('='.repeat(80));
    console.log(`Duplicate groups resolved: ${kept}`);
    console.log(`Duplicate records removed:  ${removed}`);
    console.log('='.repeat(80));

    // Verify
    const remaining = await findSemanticDuplicates();
    if (remaining.length === 0) {
      console.log('\n✅ Verification passed: No semantic duplicates remain!');
    } else {
      console.log(`\n⚠️  Warning: ${remaining.length} semantic duplicates still exist`);
    }

  } catch (error) {
    console.error('❌ Error during cleanup:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

if (require.main === module) {
  main().then(() => {
    console.log('\n🎉 Semantic duplicate cleanup completed!\n');
    process.exit(0);
  }).catch((error) => {
    console.error('\n💥 Cleanup failed:', error);
    process.exit(1);
  });
}

