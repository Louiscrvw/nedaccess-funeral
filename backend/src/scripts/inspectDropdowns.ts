import { AppDataSource } from '../config/typeorm.ops';

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    console.log('='.repeat(80));
    console.log('📊 Dropdown Values Inspection Report');
    console.log('='.repeat(80));
    console.log();

    // Check for exact duplicates (same category + value)
    console.log('1️⃣  Checking for exact duplicates (category + value)...\n');
    const exactDuplicates = await AppDataSource.query(`
      SELECT 
        category, 
        value, 
        COUNT(*) as count,
        STRING_AGG(CAST(id AS VARCHAR) + ' (label: ' + label + ', sort: ' + CAST(sort_order AS VARCHAR) + ')', '; ') as details
      FROM dropdown_values
      GROUP BY category, value
      HAVING COUNT(*) > 1
      ORDER BY category, value
    `);

    if (exactDuplicates.length > 0) {
      console.log(`❌ Found ${exactDuplicates.length} exact duplicates:\n`);
      exactDuplicates.forEach((dup: any, idx: number) => {
        console.log(`${idx + 1}. ${dup.category}:${dup.value}`);
        console.log(`   Count: ${dup.count}`);
        console.log(`   Details: ${dup.details}`);
        console.log();
      });
    } else {
      console.log('✅ No exact duplicates found!\n');
    }

    // Check for similar entries (same category + label but different value)
    console.log('2️⃣  Checking for similar entries (same category + label)...\n');
    const similarEntries = await AppDataSource.query(`
      SELECT 
        category, 
        label, 
        COUNT(*) as count,
        STRING_AGG(CAST(id AS VARCHAR) + ' (value: ' + value + ')', ', ') as details
      FROM dropdown_values
      GROUP BY category, label
      HAVING COUNT(*) > 1
      ORDER BY category, label
    `);

    if (similarEntries.length > 0) {
      console.log(`⚠️  Found ${similarEntries.length} entries with same label in same category:\n`);
      similarEntries.slice(0, 10).forEach((sim: any, idx: number) => {
        console.log(`${idx + 1}. ${sim.category}:${sim.label}`);
        console.log(`   Count: ${sim.count}`);
        console.log(`   Details: ${sim.details}`);
        console.log();
      });
      if (similarEntries.length > 10) {
        console.log(`   ... and ${similarEntries.length - 10} more\n`);
      }
    } else {
      console.log('✅ No similar entries found!\n');
    }

    // Show categories with most entries
    console.log('3️⃣  Categories by entry count:\n');
    const categoryCounts = await AppDataSource.query(`
      SELECT 
        category, 
        COUNT(*) as count
      FROM dropdown_values
      GROUP BY category
      ORDER BY COUNT(*) DESC
    `);

    categoryCounts.slice(0, 15).forEach((cat: any, idx: number) => {
      console.log(`${(idx + 1).toString().padStart(2)}. ${cat.category.padEnd(35)} ${cat.count.toString().padStart(4)} entries`);
    });

    console.log();
    console.log(`Total: ${categoryCounts.length} categories\n`);

    // Show sample from Funeral Cover categories
    console.log('4️⃣  Funeral Cover form categories:\n');
    const funeralCategories = [
      'yes_no', 'title', 'gender', 'marital_status', 
      'cover_amounts', 'cover_amounts_extended', 
      'account_types', 'deduction_dates',
      'correspondence_preference', 'beneficiary_relationships',
      'children_count', 'extended_count'
    ];

    for (const category of funeralCategories) {
      const entries = await AppDataSource.query(
        'SELECT id, value, label, sort_order FROM dropdown_values WHERE category=@0 ORDER BY sort_order, id',
        [category]
      );
      
      if (entries.length > 0) {
        console.log(`   ${category}: ${entries.length} entries`);
        entries.forEach((e: any) => {
          console.log(`      ID ${e.id}: ${e.value} = "${e.label}" (sort: ${e.sort_order})`);
        });
        console.log();
      }
    }

    // Overall stats
    const totalRecords = await AppDataSource.query('SELECT COUNT(*) as count FROM dropdown_values');
    const activeRecords = await AppDataSource.query('SELECT COUNT(*) as count FROM dropdown_values WHERE is_active=1');
    const inactiveRecords = await AppDataSource.query('SELECT COUNT(*) as count FROM dropdown_values WHERE is_active=0');

    console.log('='.repeat(80));
    console.log('📈 Summary Statistics:');
    console.log('='.repeat(80));
    console.log(`Total records:    ${totalRecords[0].count}`);
    console.log(`Active records:   ${activeRecords[0].count}`);
    console.log(`Inactive records: ${inactiveRecords[0].count}`);
    console.log(`Total categories: ${categoryCounts.length}`);
    console.log('='.repeat(80));

  } catch (error) {
    console.error('❌ Error inspecting dropdowns:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

if (require.main === module) {
  main().then(() => {
    console.log('\n✅ Inspection complete!\n');
    process.exit(0);
  }).catch((error) => {
    console.error('\n💥 Inspection failed:', error);
    process.exit(1);
  });
}

