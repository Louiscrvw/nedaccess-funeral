import { AppDataSource } from '../config/typeorm.ops';

const seed: Array<{ category: string; value: string; label: string; sort: number }> = [
  { category: 'loan_term', value: '12', label: '12 months', sort: 1 },
  { category: 'loan_term', value: '24', label: '24 months', sort: 2 },
  { category: 'loan_term', value: '36', label: '36 months', sort: 3 },
  { category: 'loan_term', value: '48', label: '48 months', sort: 4 },
  { category: 'loan_term', value: '60', label: '60 months', sort: 5 },
  { category: 'loan_purpose', value: 'HomeImprovement', label: 'Home Improvement', sort: 1 },
  { category: 'loan_purpose', value: 'Education', label: 'Education', sort: 2 },
];

async function main() {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  for (const r of seed) {
    await AppDataSource.query(
      `INSERT INTO dropdown_values (category, value, label, is_active, sort_order)
       VALUES (?, ?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE label=VALUES(label), is_active=1, sort_order=VALUES(sort_order)`,
      [r.category, r.value, r.label, r.sort]
    );
  }
  // eslint-disable-next-line no-console
  console.log('Seeded dropdown values');
  await AppDataSource.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });


