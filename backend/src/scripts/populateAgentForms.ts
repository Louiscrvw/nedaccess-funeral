import { AppDataSource } from '../config/typeorm.ops.minimal';
import fs from 'fs';
import path from 'path';

async function populateAgentForms() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    console.log('🚀 Starting agent form population...');

    // Read form JSON files
    const funeralCoverPath = path.join(process.cwd(), 'src/FuneralCover.json');
    const personalLoanPath = path.join(process.cwd(), 'src/PersonalLoan.json');

    const funeralCover = JSON.parse(fs.readFileSync(funeralCoverPath, 'utf8'));
    const personalLoan = JSON.parse(fs.readFileSync(personalLoanPath, 'utf8'));

    console.log('📋 Found form definitions:');
    console.log(`  - ${funeralCover.productKey}: ${funeralCover.title} (targetAudience: ${funeralCover.targetAudience})`);
    console.log(`  - ${personalLoan.productKey}: ${personalLoan.title} (targetAudience: ${personalLoan.targetAudience})`);

    // Get products
    const products = await AppDataSource.query(`
      SELECT id, key_slug, name FROM products WHERE is_active = 1
    `);

    console.log('🏷️  Found products:', products.map((p: any) => `${p.key_slug} (ID: ${p.id})`));

    // Process each form
    for (const form of [funeralCover, personalLoan]) {
      const product = products.find((p: any) => p.key_slug === form.productKey);
      
      if (!product) {
        console.log(`⚠️  Product not found for ${form.productKey}, skipping...`);
        continue;
      }

      console.log(`\n📝 Processing ${form.productKey}...`);

      // Check if agent form definition already exists
      const existing = await AppDataSource.query(`
        SELECT TOP 1 id FROM agent_form_definitions 
        WHERE product_id = @0 AND version = @1
      `, [product.id, form.version]);

      if (existing.length) {
        console.log(`  ✅ Agent form definition already exists for ${form.productKey} v${form.version}`);
        continue;
      }

      // Insert agent form definition
      const result = await AppDataSource.query(`
        INSERT INTO agent_form_definitions (product_id, version, json_schema, title, description, is_active)
        OUTPUT INSERTED.id
        VALUES (@0, @1, @2, @3, @4, 1)
      `, [
        product.id,
        form.version,
        JSON.stringify(form),
        form.title,
        form.description || null
      ]);

      const formId = result[0]?.id;
      console.log(`  ✅ Created agent form definition ID: ${formId}`);

      // Also create/update regular form definition if it doesn't exist
      const regularFormExists = await AppDataSource.query(`
        SELECT TOP 1 id FROM form_definitions 
        WHERE product_id = @0 AND version = @1
      `, [product.id, form.version]);

      if (!regularFormExists.length) {
        const regularResult = await AppDataSource.query(`
          INSERT INTO form_definitions (product_id, version, json_schema, is_active)
          OUTPUT INSERTED.id
          VALUES (@0, @1, @2, 1)
        `, [product.id, form.version, JSON.stringify(form)]);

        console.log(`  ✅ Created regular form definition ID: ${regularResult[0]?.id}`);
      } else {
        console.log(`  ✅ Regular form definition already exists`);
      }
    }

    console.log('\n🎉 Agent form population completed successfully!');

    // Show summary
    const agentForms = await AppDataSource.query(`
      SELECT 
        afd.id,
        afd.version,
        afd.title,
        p.key_slug as product_key,
        p.name as product_name
      FROM agent_form_definitions afd
      JOIN products p ON p.id = afd.product_id
      WHERE afd.is_active = 1
      ORDER BY p.name, afd.version DESC
    `);

    console.log('\n📊 Agent Form Definitions Summary:');
    agentForms.forEach((form: any) => {
      console.log(`  - ${form.product_key}: ${form.title} (v${form.version}) [ID: ${form.id}]`);
    });

  } catch (error) {
    console.error('❌ Error populating agent forms:', error);
    throw error;
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

// Run if called directly
if (require.main === module) {
  populateAgentForms()
    .then(() => {
      console.log('✅ Script completed successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('❌ Script failed:', error);
      process.exit(1);
    });
}

export default populateAgentForms;
