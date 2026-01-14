import { AppDataSource } from '../config/typeorm.ops';

/**
 * Cleanup duplicate dropdown values for gender and marital_status
 * 
 * This script:
 * 1. Deletes ALL existing gender/marital_status entries from dropdown_values table
 * 2. Updates application_answers table to migrate old values to standardized format
 * 3. Standardized format uses capitalized full words: Male, Female, Single, Married, etc.
 * 
 * Run this BEFORE running yarn load:all to ensure clean state
 */

interface AnswerRow {
  id: number;
  field_key: string;
  field_value: string;
}

const genderMappings: Record<string, string> = {
  'M': 'Male',
  'm': 'Male',
  'male': 'Male',
  'MALE': 'Male',
  'Male': 'Male',
  'F': 'Female',
  'f': 'Female',
  'female': 'Female',
  'FEMALE': 'Female',
  'Female': 'Female'
};

const maritalStatusMappings: Record<string, string> = {
  'S': 'Single',
  's': 'Single',
  'single': 'Single',
  'SINGLE': 'Single',
  'Single': 'Single',
  'M': 'Married',
  'm': 'Married',
  'married': 'Married',
  'MARRIED': 'Married',
  'Married': 'Married',
  'D': 'Divorced',
  'd': 'Divorced',
  'divorced': 'Divorced',
  'DIVORCED': 'Divorced',
  'Divorced': 'Divorced',
  'P': 'Separated',
  'p': 'Separated',
  'separated': 'Separated',
  'SEPARATED': 'Separated',
  'Separated': 'Separated',
  'W': 'Widowed',
  'w': 'Widowed',
  'widowed': 'Widowed',
  'WIDOWED': 'Widowed',
  'Widowed': 'Widowed',
  'Other': 'Other',
  'other': 'Other',
  'OTHER': 'Other'
};

async function cleanupDropdownDuplicates(): Promise<void> {
  console.log('Starting dropdown cleanup...\n');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // Step 1: Show current state
    console.log('=== Current State ===');
    const currentGender = await AppDataSource.query(
      'SELECT id, category, value, label FROM dropdown_values WHERE category = @0 ORDER BY sort_order',
      ['gender']
    );
    const currentMarital = await AppDataSource.query(
      'SELECT id, category, value, label FROM dropdown_values WHERE category = @0 ORDER BY sort_order',
      ['marital_status']
    );
    
    console.log(`Gender entries: ${currentGender.length}`);
    currentGender.forEach((row: any) => {
      console.log(`  - ${row.value} (${row.label})`);
    });
    
    console.log(`\nMarital Status entries: ${currentMarital.length}`);
    currentMarital.forEach((row: any) => {
      console.log(`  - ${row.value} (${row.label})`);
    });

    // Step 2: Update application_answers table
    console.log('\n=== Updating Application Answers ===');
    
    // Get all answers with gender or marital_status fields
    const genderAnswers: AnswerRow[] = await AppDataSource.query(
      "SELECT id, field_key, field_value FROM application_answers WHERE field_key LIKE '%gender%' AND field_value IS NOT NULL"
    );
    
    const maritalAnswers: AnswerRow[] = await AppDataSource.query(
      "SELECT id, field_key, field_value FROM application_answers WHERE field_key LIKE '%marital_status%' AND field_value IS NOT NULL"
    );
    
    console.log(`Found ${genderAnswers.length} gender answers to potentially update`);
    console.log(`Found ${maritalAnswers.length} marital_status answers to potentially update`);
    
    let genderUpdated = 0;
    for (const row of genderAnswers) {
      const oldValue = row.field_value;
      const newValue = genderMappings[oldValue];
      
      if (newValue && newValue !== oldValue) {
        await AppDataSource.query(
          'UPDATE application_answers SET field_value = @0 WHERE id = @1',
          [newValue, row.id]
        );
        genderUpdated++;
        console.log(`  Updated gender: "${oldValue}" → "${newValue}" (field_key: ${row.field_key})`);
      }
    }
    
    let maritalUpdated = 0;
    for (const row of maritalAnswers) {
      const oldValue = row.field_value;
      const newValue = maritalStatusMappings[oldValue];
      
      if (newValue && newValue !== oldValue) {
        await AppDataSource.query(
          'UPDATE application_answers SET field_value = @0 WHERE id = @1',
          [newValue, row.id]
        );
        maritalUpdated++;
        console.log(`  Updated marital_status: "${oldValue}" → "${newValue}" (field_key: ${row.field_key})`);
      }
    }
    
    console.log(`\nUpdated ${genderUpdated} gender answers`);
    console.log(`Updated ${maritalUpdated} marital_status answers`);

    // Step 3: Delete all existing gender/marital_status entries from dropdown_values
    console.log('\n=== Deleting Duplicate Dropdown Entries ===');
    
    const deletedGender = await AppDataSource.query(
      'DELETE FROM dropdown_values WHERE category = @0',
      ['gender']
    );
    console.log(`Deleted ${deletedGender.rowsAffected || currentGender.length} gender entries`);
    
    const deletedMarital = await AppDataSource.query(
      'DELETE FROM dropdown_values WHERE category = @0',
      ['marital_status']
    );
    console.log(`Deleted ${deletedMarital.rowsAffected || currentMarital.length} marital_status entries`);

    // Step 4: Verify cleanup
    console.log('\n=== Verification ===');
    const remainingGender = await AppDataSource.query(
      'SELECT COUNT(*) as count FROM dropdown_values WHERE category = @0',
      ['gender']
    );
    const remainingMarital = await AppDataSource.query(
      'SELECT COUNT(*) as count FROM dropdown_values WHERE category = @0',
      ['marital_status']
    );
    
    console.log(`Remaining gender entries: ${remainingGender[0].count} (should be 0)`);
    console.log(`Remaining marital_status entries: ${remainingMarital[0].count} (should be 0)`);
    
    if (remainingGender[0].count === 0 && remainingMarital[0].count === 0) {
      console.log('\n✅ Cleanup successful! Database is ready for yarn load:all');
    } else {
      console.log('\n⚠️  Warning: Some entries remain. Manual cleanup may be needed.');
    }

  } catch (error) {
    console.error('Error during cleanup:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

// Run the script
if (require.main === module) {
  cleanupDropdownDuplicates().then(() => {
    console.log('\n🎉 Dropdown cleanup completed!');
    process.exit(0);
  }).catch((error) => {
    console.error('\n❌ Dropdown cleanup failed:', error);
    process.exit(1);
  });
}

export default cleanupDropdownDuplicates;
