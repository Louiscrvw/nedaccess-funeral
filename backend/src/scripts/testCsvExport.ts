import { AppDataSource } from '../config/typeorm.ops';
import { fetchAllApplicationsForExport } from '../services/csvExport';

async function main() {
  console.log('🧪 Testing CSV Export Fix...\n');
  
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    console.log('=== Testing fetchAllApplicationsForExport() ===');
    const result = await fetchAllApplicationsForExport();
    
    console.log(`\n✅ SUCCESS!`);
    console.log(`  Applications found: ${result.applications.length}`);
    console.log(`  Product name: ${result.productName}`);
    console.log(`  Columns: ${result.columns.length}`);
    
    if (result.applications.length > 0) {
      console.log('\n=== Sample Applications ===');
      result.applications.slice(0, 5).forEach((app) => {
        console.log(`  App ID ${app.id}: ${app.product_key} - ${app.status} - ${app.client_email}`);
      });
    }
    
    console.log('\n=== Testing with funeral_cover filter ===');
    const funeralResult = await fetchAllApplicationsForExport('funeral_cover');
    console.log(`  Funeral cover applications found: ${funeralResult.applications.length}`);
    
    console.log('\n🎉 CSV Export is working!');
  } catch (error) {
    console.error('❌ Error:', error);
    throw error;
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}

