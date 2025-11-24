#!/usr/bin/env ts-node
/**
 * Check Query Structure
 * 
 * Validates that all SQL queries are in src/queries/ directory
 * and route files don't contain inline AppDataSource.query() calls
 */

import * as fs from 'fs';
import * as path from 'path';

const ROUTES_DIR = path.join(__dirname, '../routes');

interface Violation {
  file: string;
  line: number;
  code: string;
}

function getAllTsFiles(dir: string): string[] {
  const files: string[] = [];
  
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      
      if (entry.isDirectory()) {
        files.push(...getAllTsFiles(fullPath));
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        files.push(fullPath);
      }
    }
  } catch (err) {
    // Directory doesn't exist or can't be read
  }
  
  return files;
}

function findInlineQueries(filePath: string): Violation[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  const violations: Violation[] = [];

  // Pattern: AppDataSource.query( or AppDataSource.query (with space)
  const queryPattern = /AppDataSource\.query\s*\(/;
  
  lines.forEach((line, index) => {
    if (queryPattern.test(line)) {
      // Skip if it's a comment
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/**')) {
        return;
      }
      
      violations.push({
        file: filePath,
        line: index + 1,
        code: trimmed.substring(0, 80), // Limit length
      });
    }
  });

  return violations;
}

function checkQueryStructure(): void {
  console.log('🔍 Checking query structure...\n');

  // Get all TypeScript files in routes directory
  const routeFiles = getAllTsFiles(ROUTES_DIR);
  
  if (routeFiles.length === 0) {
    console.log('⚠️  No route files found to check\n');
    return;
  }

  const violations: Violation[] = [];

  // Check each route file
  for (const file of routeFiles) {
    const fileViolations = findInlineQueries(file);
    violations.push(...fileViolations);
  }

  // Report violations
  if (violations.length > 0) {
    console.error('❌ Found inline SQL queries in route files:\n');
    violations.forEach((violation) => {
      const relativePath = path.relative(process.cwd(), violation.file);
      console.error(`  ${relativePath}:${violation.line}`);
      console.error(`    ${violation.code}\n`);
    });
    console.error('💡 Move these queries to src/queries/ directory');
    console.error('💡 See src/queries/README.md for guidelines\n');
    process.exit(1);
  }

  console.log('✅ All SQL queries are properly structured!');
  console.log(`   Checked ${routeFiles.length} route files\n`);
}

// Run check
try {
  checkQueryStructure();
} catch (error) {
  console.error('Error checking query structure:', error);
  process.exit(1);
}

