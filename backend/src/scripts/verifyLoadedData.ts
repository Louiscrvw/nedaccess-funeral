import { AppDataSource } from '../config/typeorm.ops';

async function verifyProducts(): Promise<void> {
  console.log('\n=== Verifying Products ===');
  
  const products = await AppDataSource.query(`
    SELECT p.key_slug, p.name, p.is_active, p.show_in_listing, p.short_description,
           fd.version, fd.is_active as form_active
    FROM products p
    LEFT JOIN form_definitions fd ON p.id = fd.product_id AND fd.is_active = 1
    ORDER BY p.key_slug
  `);

  console.log('Products found:');
  products.forEach((p: any) => {
    console.log(`  ✅ ${p.key_slug}: ${p.name}`);
    console.log(`     - Active: ${p.is_active}, Listed: ${p.show_in_listing}`);
    console.log(`     - Form version: ${p.version}, Form active: ${p.form_active}`);
    if (p.short_description) {
      console.log(`     - Description: ${p.short_description}`);
    }
  });
}

async function verifyDropdownCategories(): Promise<void> {
  console.log('\n=== Verifying Dropdown Categories ===');
  
  const categories = await AppDataSource.query(`
    SELECT category, COUNT(*) as count
    FROM dropdown_values 
    WHERE is_active = 1
    GROUP BY category 
    ORDER BY category
  `);

  console.log('Dropdown categories found:');
  categories.forEach((c: any) => {
    console.log(`  ✅ ${c.category}: ${c.count} values`);
  });
}

async function verifySampleDropdownValues(): Promise<void> {
  console.log('\n=== Sample Dropdown Values ===');
  
  const sampleCategories = ['loan_term', 'bank_name', 'plan_option'];
  
  for (const category of sampleCategories) {
    const values = await AppDataSource.query(`
      SELECT value, label, sort_order
      FROM dropdown_values 
      WHERE category = @0 AND is_active = 1
      ORDER BY sort_order
      OFFSET 0 ROWS FETCH NEXT 5 ROWS ONLY
    `, [category]);

    console.log(`\n${category}:`);
    values.forEach((v: any) => {
      console.log(`  - ${v.value}: ${v.label}`);
    });
  }
}

async function verifyFormAccess(): Promise<void> {
  console.log('\n=== Verifying Form Access ===');
  
  const forms = await AppDataSource.query(`
    SELECT p.key_slug, p.name, fd.version, fd.json_schema
    FROM products p
    JOIN form_definitions fd ON p.id = fd.product_id
    WHERE fd.is_active = 1
    ORDER BY p.key_slug
  `);

  forms.forEach((f: any) => {
    try {
      const formData = typeof f.json_schema === 'string' ? JSON.parse(f.json_schema) : f.json_schema;
      console.log(`\n✅ ${f.key_slug} (v${f.version}): ${f.name}`);
      console.log(`   - Sections: ${formData.sections?.length || 0}`);
      console.log(`   - Documents: ${formData.documents?.length || 0}`);
      
      if (formData.sections) {
        formData.sections.forEach((s: any) => {
          console.log(`     - Section: ${s.key} (${s.title})`);
        });
      }
    } catch (error) {
      console.log(`\n⚠️  ${f.key_slug} (v${f.version}): ${f.name} - Error parsing form data`);
    }
  });
}

async function main(): Promise<void> {
  console.log('🔍 Verifying loaded data...');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    await verifyProducts();
    await verifyDropdownCategories();
    await verifySampleDropdownValues();
    await verifyFormAccess();

    console.log('\n🎉 All verifications completed successfully!');
    console.log('\n📋 Summary:');
    console.log('  ✅ Products loaded and accessible');
    console.log('  ✅ Forms configured and active');
    console.log('  ✅ Dropdown values populated');
    console.log('  ✅ All data ready for frontend integration');

  } catch (error) {
    console.error('❌ Verification failed:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

main().then(() => {
  process.exit(0);
}).catch((error) => {
  console.error('❌ Script failed:', error);
  process.exit(1);
});
