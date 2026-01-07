import { MigrationInterface, QueryRunner } from "typeorm";

export class CleanupLoanPurposeValues20251218120100 implements MigrationInterface {
    name = 'CleanupLoanPurposeValues20251218120100'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Delete old loan_purpose values that are no longer needed
        await queryRunner.query(`
            DELETE FROM dropdown_values 
            WHERE category = 'loan_purpose' 
            AND value IN ('HomeImprovement', 'Medical', 'VehicleRepair', 'BusinessCapital', 'Travel')
        `);
        
        console.log('✅ Deleted old loan_purpose values: HomeImprovement, Medical, VehicleRepair, BusinessCapital, Travel');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Restore the deleted values if needed
        await queryRunner.query(`
            INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES
            ('loan_purpose', 'HomeImprovement', 'Home Improvement', 1, 1),
            ('loan_purpose', 'Medical', 'Medical Expenses', 1, 4),
            ('loan_purpose', 'VehicleRepair', 'Vehicle Repair', 1, 5),
            ('loan_purpose', 'BusinessCapital', 'Business Capital', 1, 6),
            ('loan_purpose', 'Travel', 'Travel', 1, 7)
        `);
        
        console.log('✅ Restored old loan_purpose values');
    }
}

