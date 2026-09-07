/**
 * Script to load Namibian bank branches from CSV into the dropdown_values table
 * 
 * Usage: yarn ts-node src/scripts/loadBankBranches.ts
 * 
 * This script:
 * 1. Parses the NAMIBIAN BANK BRANCHES CODES.csv file
 * 2. Creates bank entries in category 'bank_name'
 * 3. Creates branch entries in category 'bank_branch' with parent references
 */

import * as fs from 'fs';
import * as path from 'path';
import { AppDataSource } from '../config/typeorm.ops';

interface BranchEntry {
  bank: string;
  branchName: string;
  branchCode: string;
}

async function parseCSV(filePath: string): Promise<BranchEntry[]> {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n').filter(line => line.trim());
  
  // Skip header row
  const dataLines = lines.slice(1);
  
  const entries: BranchEntry[] = [];
  
  for (const line of dataLines) {
    // Handle CSV parsing (simple case - no quotes with commas inside)
    const parts = line.split(',');
    if (parts.length >= 3) {
      const bank = parts[0]?.trim() || '';
      const branchName = parts[1]?.trim() || '';
      const branchCode = parts[2]?.trim() || '';
      
      if (bank && branchName && branchCode) {
        entries.push({ bank, branchName, branchCode });
      }
    }
  }
  
  return entries;
}

async function seedBankBranchesFromCsv(): Promise<{ banksInserted: number; banksUpdated: number; branchesInserted: number; branchesUpdated: number }> {
  console.log('Loading bank branches from CSV...');
  
  // Path to CSV file
  const csvPath = path.join(process.cwd(), 'NAMIBIAN BANK BRANCHES  CODES.csv');
  
  if (!fs.existsSync(csvPath)) {
    throw new Error(`CSV file not found: ${csvPath}`);
  }
  
  // Parse CSV
  const entries = await parseCSV(csvPath);
  console.log(`Parsed ${entries.length} branch entries from CSV`);
  
  // Initialize database connection
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }
  
  // Extract unique banks
  const uniqueBanks = [...new Set(entries.map(e => e.bank))];
  console.log(`Found ${uniqueBanks.length} unique banks: ${uniqueBanks.join(', ')}`);
  
  let banksInserted = 0;
  let banksUpdated = 0;
  let branchesInserted = 0;
  let branchesUpdated = 0;
  
  // Insert/update bank entries
  console.log('\n=== Loading Banks ===');
  for (let i = 0; i < uniqueBanks.length; i++) {
    const bank = uniqueBanks[i];
    if (!bank) continue;
    
    try {
      const existing = await AppDataSource.query(
        `SELECT TOP 1 id FROM dropdown_values WHERE category = @0 AND value = @1`,
        ['bank_name', bank]
      );
      
      if (existing.length === 0) {
        await AppDataSource.query(
          `INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value) 
           VALUES (@0, @1, @2, @3, @4, @5, @6)`,
          ['bank_name', bank, bank, 1, i + 1, null, null]
        );
        banksInserted++;
        console.log(`  ✅ Inserted bank: ${bank}`);
      } else {
        await AppDataSource.query(
          `UPDATE dropdown_values SET label = @0, sort_order = @1 WHERE id = @2`,
          [bank, i + 1, existing[0].id]
        );
        banksUpdated++;
        console.log(`  🔄 Updated bank: ${bank}`);
      }
    } catch (error) {
      console.error(`  ❌ Error processing bank ${bank}:`, error);
    }
  }
  
  // Insert/update branch entries
  console.log('\n=== Loading Branches ===');
  
  // Group entries by bank for sort ordering
  const branchesByBank = new Map<string, BranchEntry[]>();
  for (const entry of entries) {
    const bankBranches = branchesByBank.get(entry.bank) || [];
    bankBranches.push(entry);
    branchesByBank.set(entry.bank, bankBranches);
  }
  
  for (const [bank, branches] of branchesByBank) {
    console.log(`\n  Processing ${branches.length} branches for ${bank}...`);
    
    // Sort branches alphabetically by name
    branches.sort((a, b) => a.branchName.localeCompare(b.branchName));
    
    for (let i = 0; i < branches.length; i++) {
      const branch = branches[i];
      if (!branch) continue;
      
      // Value is the branch code, label is "Branch Name (Code)"
      const value = branch.branchCode;
      const label = `${branch.branchName} (${branch.branchCode})`;
      
      try {
        // Check if this branch code already exists for this category
        const existing = await AppDataSource.query(
          `SELECT TOP 1 id FROM dropdown_values WHERE category = @0 AND value = @1`,
          ['bank_branch', value]
        );
        
        if (existing.length === 0) {
          await AppDataSource.query(
            `INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value) 
             VALUES (@0, @1, @2, @3, @4, @5, @6)`,
            ['bank_branch', value, label, 1, i + 1, 'bank_name', bank]
          );
          branchesInserted++;
        } else {
          // Update existing entry with parent info
          await AppDataSource.query(
            `UPDATE dropdown_values SET label = @0, sort_order = @1, parent_category = @2, parent_value = @3 WHERE id = @4`,
            [label, i + 1, 'bank_name', bank, existing[0].id]
          );
          branchesUpdated++;
        }
      } catch (error) {
        console.error(`  ❌ Error processing branch ${branch.branchName}:`, error);
      }
    }
  }
  
  console.log('\n=== Summary ===');
  console.log(`Banks: ${banksInserted} inserted, ${banksUpdated} updated`);
  console.log(`Branches: ${branchesInserted} inserted, ${branchesUpdated} updated`);
  console.log('\n✅ Bank branch loading completed!');
  
  // Verify data
  console.log('\n=== Verification ===');
  const bankCount = await AppDataSource.query(
    `SELECT COUNT(*) as cnt FROM dropdown_values WHERE category = 'bank_name'`
  );
  const branchCount = await AppDataSource.query(
    `SELECT COUNT(*) as cnt FROM dropdown_values WHERE category = 'bank_branch'`
  );
  
  console.log(`Total banks in database: ${bankCount[0]?.cnt || 0}`);
  console.log(`Total branches in database: ${branchCount[0]?.cnt || 0}`);
  
  // Show sample of branches with parent info
  const sampleBranches = await AppDataSource.query(
    `SELECT TOP 5 value, label, parent_value FROM dropdown_values WHERE category = 'bank_branch' ORDER BY parent_value, label`
  );
  console.log('\nSample branches with parent info:');
  for (const b of sampleBranches) {
    console.log(`  ${b.label} -> Parent: ${b.parent_value}`);
  }

  return { banksInserted, banksUpdated, branchesInserted, branchesUpdated };
}

async function loadBankBranches(): Promise<void> {
  try {
    await seedBankBranchesFromCsv();
  } catch (error) {
    console.error('Script failed:', error);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

export { seedBankBranchesFromCsv };

// Run the script
if (require.main === module) {
  loadBankBranches();
}

