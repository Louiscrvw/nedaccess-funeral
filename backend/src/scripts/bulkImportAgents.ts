import { AppDataSource } from '../config/typeorm.ops';
import bcrypt from 'bcryptjs';
import * as fs from 'fs';
import * as path from 'path';
import { insertUserRegistration } from '../queries/users';
import { upsertAgentProfileValue } from '../queries/agentProfiles';
import { sendPasswordReset } from '../services/email';
import { env } from '../config/env';

interface AgentRow {
  name: string;
  surname: string;
  cc: string;
  email: string;
}

/**
 * Parse command line arguments
 */
function parseArgs(): { filePath: string } {
  const args = process.argv.slice(2);
  let filePath = '';
  
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--file' && args[i + 1]) {
      const nextArg = args[++i];
      if (nextArg) {
        filePath = nextArg;
      }
    }
  }
  
  if (!filePath) {
    console.error('Usage: ts-node src/scripts/bulkImportAgents.ts --file <path-to-file>');
    console.error('Example: ts-node src/scripts/bulkImportAgents.ts --file "../AGENTS to be loaded.txt"');
    process.exit(1);
  }
  
  return { filePath };
}

/**
 * Generate random password
 */
function generateRandomPassword(length: number): string {
  const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
  let password = '';
  for (let i = 0; i < length; i++) {
    password += charset.charAt(Math.floor(Math.random() * charset.length));
  }
  return password;
}

/**
 * Parse TSV file and return agent rows
 */
function parseAgentFile(filePath: string): AgentRow[] {
  const fullPath = path.resolve(filePath);
  
  if (!fs.existsSync(fullPath)) {
    throw new Error(`File not found: ${fullPath}`);
  }
  
  const content = fs.readFileSync(fullPath, 'utf-8');
  // Handle both Windows (CRLF) and Unix (LF) line endings
  const lines = content.split(/\r?\n/).filter(line => line.trim());
  
  if (lines.length < 2) {
    throw new Error('File must contain at least a header row and one data row');
  }
  
  console.log(`📊 File contains ${lines.length} total lines (including header)`);
  
  // Skip header row
  const dataLines = lines.slice(1);
  const agents: AgentRow[] = [];
  
  console.log(`📊 Processing ${dataLines.length} data rows...`);
  
  for (let i = 0; i < dataLines.length; i++) {
    const rawLine = dataLines[i];
    if (!rawLine) continue;
    const line = rawLine.trim();
    if (!line) continue;
    
    // Split by tab
    const parts = line.split('\t');
    
    if (parts.length < 4) {
      console.warn(`⚠️  Skipping malformed row ${i + 2}: ${line}`);
      continue;
    }
    
    const name = parts[0]?.trim();
    const surname = parts[1]?.trim();
    const cc = parts[2]?.trim();
    let email = parts[3]?.trim();
    
    if (!name || !surname || !cc || !email) {
      console.warn(`⚠️  Skipping incomplete row ${i + 2}: missing required fields`);
      continue;
    }
    
    // Clean email: remove spaces and convert to lowercase
    email = email.replace(/\s+/g, '').toLowerCase();
    
    // Validate email format
    if (!email.includes('@') || !email.includes('.')) {
      console.warn(`⚠️  Skipping row ${i + 2}: invalid email format: ${parts[3]?.trim()} (cleaned: ${email})`);
      continue;
    }
    
    agents.push({ name, surname, cc, email });
  }
  
  console.log(`✅ Successfully parsed ${agents.length} valid agent rows`);
  
  return agents;
}

/**
 * Generate username from email
 */
function generateUsername(email: string, existingUsernames: Set<string>): string {
  const baseUsername = email.split('@')[0] || email.substring(0, 20);
  let username = baseUsername;
  let counter = 1;
  
  while (existingUsernames.has(username)) {
    username = `${baseUsername}${counter}`;
    counter++;
  }
  
  existingUsernames.add(username);
  return username;
}

async function main() {
  const { filePath } = parseArgs();
  
  console.log('🚀 Starting bulk agent import...');
  console.log(`📄 Reading file: ${filePath}`);
  
  // Parse file
  let agents: AgentRow[];
  try {
    agents = parseAgentFile(filePath);
    console.log(`✅ Parsed ${agents.length} agents from file`);
    if (agents.length === 0) {
      console.error('❌ No valid agents found in file');
      process.exit(1);
    }
  } catch (error: any) {
    console.error('❌ Failed to parse file:', error.message);
    process.exit(1);
  }
  
  // Initialize database
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }
  
  const stats = {
    total: agents.length,
    created: 0,
    skipped: 0,
    failed: 0,
    emailSent: 0,
    emailFailed: 0,
  };
  
  const errors: Array<{ email: string; error: string }> = [];
  const existingUsernames = new Set<string>();
  
  // Pre-load existing usernames to avoid conflicts
  const existingUsers = await AppDataSource.query('SELECT username FROM users WHERE username IS NOT NULL');
  existingUsers.forEach((u: any) => {
    if (u.username) existingUsernames.add(u.username);
  });
  
  console.log(`\n📋 Processing ${agents.length} agents...\n`);
  
  for (let i = 0; i < agents.length; i++) {
    const agent = agents[i];
    if (!agent) continue;
    const rowNum = i + 2; // Account for header row
    
    try {
      // Check if user already exists
      const existing = await AppDataSource.query(
        'SELECT TOP 1 id, email FROM users WHERE email=@0',
        [agent.email]
      );
      
      if (existing.length > 0) {
        console.log(`⏭️  [${rowNum}] SKIPPED: ${agent.email} (already exists)`);
        stats.skipped++;
        continue;
      }
      
      // Generate temporary password
      const tempPassword = generateRandomPassword(12);
      const passwordHash = await bcrypt.hash(tempPassword, 12);
      
      // Generate username
      const username = generateUsername(agent.email, existingUsernames);
      
      // Create user
      const agentRolesJson = JSON.stringify(['agent']);
      const now = new Date();
      
      const userResult = await insertUserRegistration({
        email: agent.email,
        username,
        passwordHash,
        rolesJson: agentRolesJson,
        cellPhone: null,
        verificationToken: null, // Agents are auto-verified
        verificationExpiresAt: null,
        emailVerifiedAt: now, // Auto-verify agents
        requiresPasswordChange: true, // Require password change on first login
        createdByAdminId: null, // Bulk import - no specific admin
        firstName: agent.name,
        lastName: agent.surname,
      });
      
      const userId = Number(userResult[0]?.id);
      
      if (!userId) {
        throw new Error('Failed to get user ID after creation');
      }
      
      // Insert CC number into agent_profile_values
      await upsertAgentProfileValue(userId, 'cc_number', agent.cc);
      
      console.log(`✅ [${rowNum}] CREATED: ${agent.name} ${agent.surname} (${agent.email}) - User ID: ${userId}, CC: ${agent.cc}`);
      stats.created++;
      
      // Send welcome email with temporary password
      try {
        const baseUrl = env.FRONTEND_ORIGIN || 'http://localhost:3000';
        await sendPasswordReset({
          email: agent.email,
          resetUrl: `${baseUrl}/login`,
          temporaryPassword: tempPassword,
        });
        
        console.log(`   📧 Email sent successfully`);
        stats.emailSent++;
      } catch (emailError: any) {
        console.warn(`   ⚠️  Email failed: ${emailError.message}`);
        stats.emailFailed++;
        // Continue - user is created even if email fails
      }
      
    } catch (error: any) {
      console.error(`❌ [${rowNum}] FAILED: ${agent.email} - ${error.message}`);
      stats.failed++;
      errors.push({
        email: agent.email,
        error: error.message,
      });
    }
  }
  
  // Print summary
  console.log('\n' + '='.repeat(60));
  console.log('📊 SUMMARY');
  console.log('='.repeat(60));
  console.log(`Total agents in file: ${stats.total}`);
  console.log(`✅ Created: ${stats.created}`);
  console.log(`⏭️  Skipped (already exists): ${stats.skipped}`);
  console.log(`❌ Failed: ${stats.failed}`);
  console.log(`📧 Emails sent: ${stats.emailSent}`);
  console.log(`⚠️  Email failures: ${stats.emailFailed}`);
  
  if (errors.length > 0) {
    console.log('\n❌ ERRORS:');
    errors.forEach((e) => {
      console.log(`   - ${e.email}: ${e.error}`);
    });
  }
  
  console.log('\n✅ Bulk import completed!');
  
  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error('❌ Bulk import failed:', err);
  process.exit(1);
});
