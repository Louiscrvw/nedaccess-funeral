import { AppDataSource } from '../config/typeorm.ops';

async function main(): Promise<void> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Ensure Namibia exists
    const existingNa = await AppDataSource.query(
      'SELECT TOP 1 id FROM dropdown_values WHERE category=@0 AND value=@1',
      ['country', 'NA']
    );
    if (!existingNa.length) {
      await AppDataSource.query(
        'INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES (@0, @1, @2, @3, @4)',
        ['country', 'NA', 'Namibia', 1, 1]
      );
      // eslint-disable-next-line no-console
      console.log('Inserted Namibia as first entry');
    }

    // Shift all other countries down by 1 (preserve relative ordering)
    await AppDataSource.query(
      'UPDATE dropdown_values SET sort_order = ISNULL(sort_order, 0) + 1 WHERE category=@0 AND value<>@1',
      ['country', 'NA']
    );

    // Force Namibia to be active and first
    await AppDataSource.query(
      'UPDATE dropdown_values SET label=@0, is_active=1, sort_order=1 WHERE category=@1 AND value=@2',
      ['Namibia', 'country', 'NA']
    );

    // Optional: show a quick summary
    const rows = await AppDataSource.query(
      'SELECT value, label, sort_order FROM dropdown_values WHERE category=@0 ORDER BY sort_order, label',
      ['country']
    );
    // eslint-disable-next-line no-console
    console.log(`Updated ${rows.length} country rows. First three:`, rows.slice(0, 3));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Failed to resequence countries:', err);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  }
}

main().then(() => process.exit(0));


