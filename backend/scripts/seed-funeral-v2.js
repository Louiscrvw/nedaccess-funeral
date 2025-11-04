require('dotenv/config');

async function main() {
  const { AppDataSource } = require('../dist/config/typeorm.ops');

  async function ensure() {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  }

  async function getProductIdByKey(productKey) {
    const rows = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
    if (!rows.length) throw new Error('Product not found: ' + productKey);
    return Number(rows[0].id);
  }

  async function createUser(i) {
    const email = `seed.funeralv2.${Date.now()}.${i}@example.com`;
    const username = email.split('@')[0];
    const res = await AppDataSource.query(
      `INSERT INTO users (email, username, password_hash, roles, email_verified_at)
       OUTPUT INSERTED.id
       VALUES (@0,@1,'seed','user',GETUTCDATE())`,
      [email.toLowerCase(), username]
    );
    return String(res[0].id);
  }

  async function insertApp(userId, productId) {
    const res = await AppDataSource.query(
      `INSERT INTO applications (user_id, product_id, status)
       OUTPUT INSERTED.id
       VALUES (@0,@1,'SUBMITTED')`,
      [userId, productId]
    );
    return Number(res[0].id);
  }

  async function upsertAnswer(appId, key, value) {
    const val = JSON.stringify(value);
    const exists = await AppDataSource.query(
      'SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1',
      [appId, key]
    );
    if (exists.length) {
      await AppDataSource.query(
        'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
        [appId, key, val]
      );
    } else {
      await AppDataSource.query(
        'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
        [appId, key, val]
      );
    }
  }

  await ensure();
  const productKey = 'funeral_cover_v2';
  const productId = await getProductIdByKey(productKey);
  const count = Number(process.env.SEED_FUNERAL_V2_COUNT || 3);
  const created = [];

  for (let i = 1; i <= count; i++) {
    console.log(`[seed] creating ${productKey} #${i}/${count}...`);
    const userId = await createUser(i);
    const appId = await insertApp(userId, productId);

    // plan_details
    await upsertAnswer(appId, 'plan_details.plan_option', 'A_INDIVIDUAL');
    await upsertAnswer(appId, 'plan_details.individual_cover_amount', '5000');
    await upsertAnswer(appId, 'plan_details.start_date', new Date().toISOString().slice(0,10));

    // financial_needs_analysis
    await upsertAnswer(appId, 'financial_needs_analysis.product_explained_adequately', true);
    await upsertAnswer(appId, 'financial_needs_analysis.have_dependents', false);
    await upsertAnswer(appId, 'financial_needs_analysis.can_afford_premium', true);

    // main_insured
    await upsertAnswer(appId, 'main_insured.title', 'MR');
    await upsertAnswer(appId, 'main_insured.gender', 'MALE');
    await upsertAnswer(appId, 'main_insured.surname', 'Seed');
    await upsertAnswer(appId, 'main_insured.first_names', `Applicant ${i}`);
    await upsertAnswer(appId, 'main_insured.id_or_passport', `ID${Date.now()}${i}`);
    await upsertAnswer(appId, 'main_insured.date_of_birth', '1990-01-01');
    await upsertAnswer(appId, 'main_insured.marital_status', 'SINGLE');
    await upsertAnswer(appId, 'main_insured.cell', '+264811234567');
    await upsertAnswer(appId, 'main_insured.email', `seed.applicant.${i}@example.com`);
    await upsertAnswer(appId, 'main_insured.postal_address_line1', 'PO Box 123');
    await upsertAnswer(appId, 'main_insured.suburb', 'Windhoek West');
    await upsertAnswer(appId, 'main_insured.town', 'Windhoek');

    // beneficiary
    await upsertAnswer(appId, 'beneficiary.relationship', 'SPOUSE');
    await upsertAnswer(appId, 'beneficiary.id_number', `BID${Date.now()}${i}`);
    await upsertAnswer(appId, 'beneficiary.surname', 'Beneficiary');
    await upsertAnswer(appId, 'beneficiary.first_name', 'Jane');

    // payment_options
    await upsertAnswer(appId, 'payment_options.payment_option', 'CASH');

    // total premiums (readonly in UI)
    await upsertAnswer(appId, 'total_premiums.total_monthly', 250);

    // reflect status in answers too
    await upsertAnswer(appId, 'app.status', 'SUBMITTED');

    created.push(appId);
  }

  const total = await AppDataSource.query(
    'SELECT COUNT(*) as cnt FROM applications WHERE product_id=@0 AND status=@1',
    [productId, 'SUBMITTED']
  );
  console.log('[seed] created application IDs:', created);
  console.log('[seed] total submitted for product now:', total[0]?.cnt);

  await AppDataSource.destroy();
}

main().catch(async (err) => {
  console.error('[seed] failed:', err);
  try { const { AppDataSource } = require('../dist/config/typeorm.ops'); if (AppDataSource.isInitialized) await AppDataSource.destroy(); } catch {}
  process.exit(1);
});


