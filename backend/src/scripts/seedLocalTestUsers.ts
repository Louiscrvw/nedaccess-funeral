import bcrypt from 'bcryptjs';
import { AppDataSource } from '../config/typeorm.ops';
import { agentProfiles as QAgentProfiles } from '../queries';

type SeedUser = {
  email: string;
  password: string;
  username: string;
  roles: string[];
};

const USERS: SeedUser[] = [
  { email: 'admin@nedaccess.local', password: 'Admin123!', username: 'admin', roles: ['admin', 'super_admin'] },
  { email: 'agent@nedaccess.local', password: 'Agent123!', username: 'agent', roles: ['agent'] },
  { email: 'customer@nedaccess.local', password: 'Customer123!', username: 'customer', roles: ['user'] },
  { email: 'ops@nedaccess.local', password: 'Ops123!', username: 'ops', roles: ['ops'] },
];

async function upsertUser(user: SeedUser): Promise<number> {
  const emailLower = user.email.toLowerCase();
  const hash = await bcrypt.hash(user.password, 12);
  const rolesJson = JSON.stringify(user.roles);
  const existing = await AppDataSource.query('SELECT TOP 1 id FROM users WHERE email=@0', [emailLower]);

  if (existing.length) {
    await AppDataSource.query(
      `UPDATE users
       SET password_hash=@0,
           username=@1,
           roles=@2,
           email_verified_at=GETUTCDATE(),
           last_login_at=GETUTCDATE(),
           deleted_at=NULL,
           disabled_at=NULL
       WHERE id=@3`,
      [hash, user.username, rolesJson, existing[0].id]
    );
    console.log(`Updated ${emailLower} id=${existing[0].id} roles=${rolesJson}`);
    return Number(existing[0].id);
  }

  const inserted = await AppDataSource.query(
    `INSERT INTO users (email, username, password_hash, roles, email_verified_at, last_login_at)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, GETUTCDATE(), GETUTCDATE())`,
    [emailLower, user.username, hash, rolesJson]
  );
  console.log(`Created ${emailLower} id=${inserted[0].id} roles=${rolesJson}`);
  return Number(inserted[0].id);
}

async function markCustomerKycPassed(userId: number): Promise<void> {
  const validityDays = 365;
  const validUntil = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);
  const sessionKey = `local-seed-${userId}`;

  let sessionId: number;
  const existingSession = await AppDataSource.query(
    `SELECT TOP 1 id FROM kyc_sessions WHERE user_id=@0 AND session_id=@1`,
    [userId, sessionKey]
  );

  if (existingSession.length) {
    sessionId = Number(existingSession[0].id);
    await AppDataSource.query(
      `UPDATE kyc_sessions SET status='PASSED', expires_at=@0, updated_at=GETUTCDATE() WHERE id=@1`,
      [validUntil, sessionId]
    );
  } else {
    const inserted = await AppDataSource.query(
      `INSERT INTO kyc_sessions (user_id, session_id, kind, status, document_type, expires_at)
       OUTPUT INSERTED.id
       VALUES (@0, @1, 'KYC', 'PASSED', 'NATIONAL_ID', @2)`,
      [userId, sessionKey, validUntil]
    );
    sessionId = Number(inserted[0].id);
  }

  const existingIdentity = await AppDataSource.query(
    'SELECT TOP 1 id FROM identities WHERE user_id=@0',
    [userId]
  );

  if (existingIdentity.length) {
    await AppDataSource.query(
      `UPDATE identities
       SET kyc_session_id=@0, title='MR', first_name='Test', last_name='Customer',
           date_of_birth='1990-01-15', sex='M', nationality='Namibian',
           id_type='NATIONAL_ID', id_number='90011500123',
           verification_source='AWS', verified_at=GETUTCDATE(), updated_at=GETUTCDATE()
       WHERE user_id=@1`,
      [sessionId, userId]
    );
  } else {
    await AppDataSource.query(
      `INSERT INTO identities (
         user_id, kyc_session_id, title, first_name, last_name,
         date_of_birth, sex, nationality, id_type, id_number,
         verification_source, verified_at, created_at, updated_at
       ) VALUES (
         @0, @1, 'MR', 'Test', 'Customer', '1990-01-15', 'M', 'Namibian',
         'NATIONAL_ID', '90011500123', 'AWS', GETUTCDATE(), GETUTCDATE(), GETUTCDATE()
       )`,
      [userId, sessionId]
    );
  }

  await AppDataSource.query(
    `UPDATE users
     SET kyc_status='PASSED',
         kyc_passed_at=GETUTCDATE(),
         kyc_valid_until=@0,
         last_kyc_session_id=@1,
         updated_at=GETUTCDATE()
     WHERE id=@2`,
    [validUntil, sessionId, userId]
  );
  console.log(`KYC PASSED for customer userId=${userId} sessionId=${sessionId}`);
}

// Agent-side endpoints only accept clients the agent onboarded
// (users.onboarded_by_agent_id), so the seeded customer needs that link to be
// usable for local agent-flow testing.
async function linkClientToAgent(clientId: number, agentId: number): Promise<void> {
  await AppDataSource.query(
    'UPDATE users SET onboarded_by_agent_id=@0, updated_at=GETUTCDATE() WHERE id=@1',
    [agentId, clientId]
  );
  console.log(`Linked customer userId=${clientId} to agent userId=${agentId}`);
}

async function seedAgentProfile(userId: number): Promise<void> {
  const defs = await AppDataSource.query(
    `SELECT field_key FROM agent_profile_field_definitions WHERE field_key='tcs_agent_code'`
  );
  if (!defs.length) {
    await AppDataSource.query(
      `INSERT INTO agent_profile_field_definitions (field_key, field_label, field_type, required, display_order, active)
       VALUES ('tcs_agent_code', 'TCS Agent Code', 'text', 0, 99, 1)`
    );
  }
  await QAgentProfiles.upsertAgentProfileValue(userId, 'tcs_agent_code', 'LOCAL-AGENT-001');
  console.log(`Seeded tcs_agent_code for agent userId=${userId}`);
}

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  let customerId: number | null = null;
  let agentId: number | null = null;
  for (const user of USERS) {
    const id = await upsertUser(user);
    if (user.roles.includes('user') && user.email === 'customer@nedaccess.local') {
      customerId = id;
    }
    if (user.roles.includes('agent') && user.email === 'agent@nedaccess.local') {
      agentId = id;
    }
  }

  if (customerId) {
    await markCustomerKycPassed(customerId);
  }
  if (agentId) {
    await seedAgentProfile(agentId);
  }
  if (customerId && agentId) {
    await linkClientToAgent(customerId, agentId);
  }

  await AppDataSource.destroy();
  console.log('Test users ready');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
