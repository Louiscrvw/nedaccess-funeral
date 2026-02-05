/**
 * Console Usage Audit Script
 * 
 * Scans the codebase for console.log/error/warn usage
 * and generates a report for migration to structured logging
 * 
 * Usage: yarn ts-node src/scripts/auditConsoleUsage.ts [--output=report.csv]
 */

import * as fs from 'fs';
import * as path from 'path';
import { glob } from 'glob';

interface ConsoleUsage {
  file: string;
  line: number;
  type: 'log' | 'error' | 'warn' | 'debug';
  context: string;
  category: 'routes' | 'services' | 'middleware' | 'queries' | 'workers' | 'other';
}

/**
 * Scan a single file for console usage
 */
async function scanFile(filePath: string): Promise<ConsoleUsage[]> {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  const usages: ConsoleUsage[] = [];
  
  // Determine file category
  let category: ConsoleUsage['category'] = 'other';
  if (filePath.includes('/routes/')) category = 'routes';
  else if (filePath.includes('/services/')) category = 'services';
  else if (filePath.includes('/middleware/')) category = 'middleware';
  else if (filePath.includes('/queries/')) category = 'queries';
  else if (filePath.includes('/workers/')) category = 'workers';
  
  lines.forEach((line, index) => {
    const match = line.match(/console\.(log|error|warn|debug)/);
    if (match) {
      usages.push({
        file: filePath,
        line: index + 1,
        type: match[1] as any,
        context: line.trim().substring(0, 100), // Truncate long lines
        category,
      });
    }
  });
  
  return usages;
}

/**
 * Main audit function
 */
async function main() {
  const args = process.argv.slice(2);
  const outputArg = args.find(arg => arg.startsWith('--output='));
  const outputFile = (outputArg ? outputArg.split('=')[1] : undefined) || 'console_usage_report.csv';
  
  console.log('🔍 Console Usage Audit Script\n');
  console.log(`Output file: ${outputFile}\n`);
  
  // Find all TypeScript files in src (excluding node_modules, dist)
  const srcDir = path.join(__dirname, '..');
  const tsFiles = await glob('**/*.ts', {
    cwd: srcDir,
    ignore: ['node_modules/**', 'dist/**', '**/*.d.ts'],
    absolute: true,
  });
  
  console.log(`Found ${tsFiles.length} TypeScript files to scan\n`);
  
  // Scan all files
  let allUsages: ConsoleUsage[] = [];
  for (const file of tsFiles) {
    const usages = await scanFile(file);
    allUsages = allUsages.concat(usages);
  }
  
  // Sort by category and file
  allUsages.sort((a, b) => {
    if (a.category !== b.category) {
      const categoryOrder = ['routes', 'services', 'middleware', 'queries', 'workers', 'other'];
      return categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category);
    }
    return a.file.localeCompare(b.file);
  });
  
  // Generate statistics
  const stats = {
    total: allUsages.length,
    byType: {} as Record<string, number>,
    byCategory: {} as Record<string, number>,
  };
  
  allUsages.forEach(usage => {
    stats.byType[usage.type] = (stats.byType[usage.type] || 0) + 1;
    stats.byCategory[usage.category] = (stats.byCategory[usage.category] || 0) + 1;
  });
  
  // Print statistics
  console.log('📊 Statistics:\n');
  console.log(`Total console usage: ${stats.total}\n`);
  console.log('By Type:');
  Object.entries(stats.byType).forEach(([type, count]) => {
    console.log(`  console.${type}: ${count}`);
  });
  console.log('\nBy Category:');
  Object.entries(stats.byCategory).forEach(([category, count]) => {
    console.log(`  ${category}: ${count}`);
  });
  console.log();
  
  // Generate CSV
  const csvLines = [
    'File,Line,Type,Category,Context',
    ...allUsages.map(usage => 
      `"${usage.file}",${usage.line},${usage.type},${usage.category},"${usage.context.replace(/"/g, '""')}"`
    )
  ];
  
  fs.writeFileSync(outputFile, csvLines.join('\n'), 'utf8');
  
  console.log(`✅ Report saved to: ${outputFile}`);
  console.log(`\n📝 Priority migration order:`);
  console.log(`1. routes/ (${stats.byCategory['routes'] || 0} occurrences) - CRITICAL`);
  console.log(`2. services/ (${stats.byCategory['services'] || 0} occurrences) - HIGH`);
  console.log(`3. middleware/ (${stats.byCategory['middleware'] || 0} occurrences) - HIGH`);
  console.log(`4. queries/ (${stats.byCategory['queries'] || 0} occurrences) - MEDIUM`);
  console.log(`5. workers/ (${stats.byCategory['workers'] || 0} occurrences) - MEDIUM`);
  console.log(`6. other/ (${stats.byCategory['other'] || 0} occurrences) - LOW`);
}

main().catch(err => {
  console.error('❌ Script failed:', err);
  process.exit(1);
});
