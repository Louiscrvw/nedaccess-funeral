import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds approved_vendor dropdown values used by the Personal Loan asset_details
 * section to populate the "Approved Vendor" field when a loan is for an
 * asset purchase. Order matches the list supplied by the business; the last
 * three entries were appended later and are out of alphabetical order.
 */
export class AddApprovedVendorOptions20260714220000 implements MigrationInterface {
  name = 'AddApprovedVendorOptions20260714220000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM dropdown_values
        WHERE category = 'approved_vendor' AND value = 'CYCLE TECH'
      )
      INSERT INTO dropdown_values (category, value, label, is_active, sort_order)
      VALUES
        ('approved_vendor', 'CYCLE TECH',                  'Cycle Tech',                  1, 1),
        ('approved_vendor', 'CYCLEDELIC',                   'Cycledelic',                   1, 2),
        ('approved_vendor', 'CYMOT',                        'Cymot',                        1, 3),
        ('approved_vendor', 'DZ GOLF INVESTMENT CC',        'DZ Golf Investment CC',        1, 4),
        ('approved_vendor', 'FORTIS ELECTRONIC SECURIT',    'Fortis Electronic Securit',    1, 5),
        ('approved_vendor', 'HIFI CORPORATION',             'HiFi Corporation',             1, 6),
        ('approved_vendor', 'INCREDIBILE CONNECTIONS',      'Incredibile Connections',      1, 7),
        ('approved_vendor', 'IRONMAN 4X4 NAMIBIA',          'Ironman 4x4 Namibia',          1, 8),
        ('approved_vendor', 'ISTORE GROVE MALL',            'iStore Grove Mall',            1, 9),
        ('approved_vendor', 'ISTORE MAERUA MALL',           'iStore Maerua Mall',           1, 10),
        ('approved_vendor', 'LOCAL PROJECTS NAMIBIALOC',    'Local Projects Namibialoc',    1, 11),
        ('approved_vendor', 'MANIES BIKE SHOP',             'Manies Bike Shop',             1, 12),
        ('approved_vendor', 'N/A',                          'N/A',                          1, 13),
        ('approved_vendor', 'NANODOG',                      'Nanodog',                      1, 14),
        ('approved_vendor', 'NICTUS',                       'Nictus',                       1, 15),
        ('approved_vendor', 'OMHANDA HARDWARE CC T/A B',    'Omhanda Hardware CC T/A B',    1, 16),
        ('approved_vendor', 'OU HOUT MEUBELS',              'Ou Hout Meubels',              1, 17),
        ('approved_vendor', 'PC CENTRE',                    'PC Centre',                    1, 18),
        ('approved_vendor', 'PUPKEWITZ MEGATECH - SOLA',    'Pupkewitz Megatech - Sola',    1, 19),
        ('approved_vendor', 'SCHOEMANS OFFICE SOLUTION',    'Schoemans Office Solution',    1, 20),
        ('approved_vendor', 'SMART/3G',                     'Smart/3G',                     1, 21),
        ('approved_vendor', 'SUNCYCLES',                    'Suncycles',                    1, 22),
        ('approved_vendor', 'TAURUS MAINTENANCE',           'Taurus Maintenance',           1, 23),
        ('approved_vendor', 'ACCESS ELECTRONICS AND IN',    'Access Electronics and In',    1, 24),
        ('approved_vendor', 'GERRIT VAN SCHALKWYK T/A',     'Gerrit van Schalkwyk t/a',     1, 25),
        ('approved_vendor', 'AVO',                          'Avo',                          1, 26)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM dropdown_values WHERE category = 'approved_vendor'
    `);
  }
}
