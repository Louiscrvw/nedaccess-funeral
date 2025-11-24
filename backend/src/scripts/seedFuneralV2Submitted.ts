/*
  Seed script: create submitted applications for product 'funeral_cover_v2'
*/
import 'dotenv/config';
import { AppDataSource } from '../config/typeorm.ops';

type SqlRow = Record<string, any>;

async function ensureInitialized(): Promise<void> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
}

async function getProductIdByKey(productKey: string): Promise<number> {
  const rows: SqlRow[] = await AppDataSource.query(
    'SELECT TOP 1 id FROM products WHERE key_slug=@0',
    [productKey]
  );
  if (!rows.length || !rows[0]) throw new Error(`Product not found: ${productKey}`);
  return Number(rows[0].id);
}

async function createSeedUser(seedIndex: number): Promise<string> {
  // Minimal required columns based on existing inserts elsewhere in codebase
  const email = `seed+funeralv2_${Date.now()}_${seedIndex}@example.com`;
  const username = email.split('@')[0];
  const passwordHash = 'seed';
  const roles = 'user';
  const result: SqlRow[] = await AppDataSource.query(
    `INSERT INTO users (email, username, password_hash, roles, email_verified_at)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, GETUTCDATE())`,
    [email.toLowerCase(), username, passwordHash, roles]
  );
  if (!result.length || !result[0]) throw new Error('Failed to create seed user');
  return String(result[0].id);
}

async function insertApplication(userId: string, productId: number): Promise<number> {
  const result: SqlRow[] = await AppDataSource.query(
    `INSERT INTO applications (user_id, product_id, status)
     OUTPUT INSERTED.id
     VALUES (@0, @1, 'SUBMITTED')`,
    [userId, productId]
  );
  if (!result.length || !result[0]) throw new Error('Failed to insert application');
  return Number(result[0].id);
}

async function upsertAnswer(applicationId: number, key: string, value: unknown): Promise<void> {
  const val = JSON.stringify(value);
  const exists: SqlRow[] = await AppDataSource.query(
    'SELECT TOP 1 1 AS x FROM application_answers WHERE application_id=@0 AND field_key=@1',
    [applicationId, key]
  );
  if (exists.length) {
    await AppDataSource.query(
      'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
      [applicationId, key, val]
    );
  } else {
    await AppDataSource.query(
      'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
      [applicationId, key, val]
    );
  }
}

async function seedOne(index: number, productId: number): Promise<number> {
  const userId = await createSeedUser(index);
  const appId = await insertApplication(userId, productId);

  // Minimal required answers to represent a plausible submitted application
  // plan_details
  await upsertAnswer(appId, 'plan_details.plan_option', 'A_INDIVIDUAL');
  await upsertAnswer(appId, 'plan_details.individual_cover_amount', '5000');
  await upsertAnswer(appId, 'plan_details.start_date', new Date().toISOString().slice(0, 10));

  // financial_needs_analysis
  await upsertAnswer(appId, 'financial_needs_analysis.product_explained_adequately', true);
  await upsertAnswer(appId, 'financial_needs_analysis.have_dependents', false);
  await upsertAnswer(appId, 'financial_needs_analysis.can_afford_premium', true);

  // main_insured (required subset)
  await upsertAnswer(appId, 'main_insured.title', 'MR');
  await upsertAnswer(appId, 'main_insured.gender', 'MALE');
  await upsertAnswer(appId, 'main_insured.surname', 'Seed');
  await upsertAnswer(appId, 'main_insured.first_names', `Applicant ${index}`);
  await upsertAnswer(appId, 'main_insured.id_or_passport', `ID${Date.now()}${index}`);
  await upsertAnswer(appId, 'main_insured.date_of_birth', '1990-01-01');
  await upsertAnswer(appId, 'main_insured.marital_status', 'SINGLE');
  await upsertAnswer(appId, 'main_insured.cell', '+264811234567');
  await upsertAnswer(appId, 'main_insured.email', `seed.applicant.${index}@example.com`);
  await upsertAnswer(appId, 'main_insured.postal_address_line1', 'PO Box 123');
  await upsertAnswer(appId, 'main_insured.suburb', 'Windhoek West');
  await upsertAnswer(appId, 'main_insured.town', 'Windhoek');

  // beneficiary
  await upsertAnswer(appId, 'beneficiary.relationship', 'SPOUSE');
  await upsertAnswer(appId, 'beneficiary.id_number', `BID${Date.now()}${index}`);
  await upsertAnswer(appId, 'beneficiary.surname', 'Beneficiary');
  await upsertAnswer(appId, 'beneficiary.first_name', 'Jane');

  // payment_options - choose CASH so conditional debit order fields are not required
  await upsertAnswer(appId, 'payment_options.payment_option', 'CASH');

  // total_premiums (readonly in UI; store a sample value)
  await upsertAnswer(appId, 'total_premiums.total_monthly', 250);

  // Persist app.status for workflow visibility parity
  await upsertAnswer(appId, 'app.status', 'SUBMITTED');

  return appId;
}

async function main(): Promise<void> {
  await ensureInitialized();
  const productKey = 'funeral_cover_v2';
  const productId = await getProductIdByKey(productKey);

  const howMany = Number(process.env.SEED_FUNERAL_V2_COUNT || 3);
  const created: number[] = [];
  for (let i = 1; i <= howMany; i++) {
    // eslint-disable-next-line no-console
    console.log(`[seed] Creating submitted ${productKey} application ${i}/${howMany}...`);
    const id = await seedOne(i, productId);
    created.push(id);
  }

  // eslint-disable-next-line no-console
  console.log(`[seed] Done. Created ${created.length} submitted applications:`, created);
  await AppDataSource.destroy();
}

main().catch(async (err) => {
  // eslint-disable-next-line no-console
  console.error('[seed] Failed:', err);
  try { if (AppDataSource.isInitialized) await AppDataSource.destroy(); } catch {}
  process.exit(1);
});


