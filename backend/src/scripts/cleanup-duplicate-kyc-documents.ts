import { AppDataSource } from '../config/typeorm.ops';

async function cleanupDuplicateKycDocuments() {
  console.log('Starting KYC document duplication cleanup...');
  
  await AppDataSource.initialize();
  
  try {
    // Find duplicates (multiple docs with same user_id + doc_key)
    const duplicates = await AppDataSource.query(`
      SELECT user_id, doc_key, COUNT(*) as cnt
      FROM kyc_documents
      WHERE doc_key IN ('kyc_id_front', 'kyc_id_back', 'kyc_selfie', 'kyc_id_hold')
      GROUP BY user_id, doc_key
      HAVING COUNT(*) > 1
      ORDER BY cnt DESC
    `);
    
    console.log(`Found ${duplicates.length} document types with duplicates`);
    
    if (duplicates.length === 0) {
      console.log('No duplicates found. Cleanup complete.');
      return;
    }
    
    let totalDeleted = 0;
    
    for (const dup of duplicates) {
      console.log(`Processing user ${dup.user_id}, ${dup.doc_key} (${dup.cnt} duplicates)`);
      
      // Keep only the most recent document NOT attached to active/passed session
      const result = await AppDataSource.query(`
        DELETE FROM kyc_documents
        WHERE id IN (
          SELECT kd.id
          FROM kyc_documents kd
          WHERE kd.user_id = @0 AND kd.doc_key = @1
            AND NOT EXISTS (
              -- Exclude if attached to active or passed session
              SELECT 1 FROM kyc_sessions ks
              WHERE (ks.selfie_doc_id = kd.id OR ks.id_front_doc_id = kd.id 
                     OR ks.id_back_doc_id = kd.id OR ks.id_hold_doc_id = kd.id)
                AND ks.status IN ('CREATED', 'PENDING', 'PROCESSING', 'PASSED')
            )
            AND kd.id NOT IN (
              -- Keep the most recent document
              SELECT TOP 1 id FROM kyc_documents
              WHERE user_id = @0 AND doc_key = @1
              ORDER BY created_at DESC
            )
        )
      `, [dup.user_id, dup.doc_key]);
      
      // SQL Server returns an array with result metadata
      const deletedCount = result && result.length > 0 ? (dup.cnt - 1) : 0;
      totalDeleted += deletedCount;
      
      console.log(`  → Cleaned up ${deletedCount} duplicate(s) for user ${dup.user_id}, ${dup.doc_key}`);
    }
    
    console.log('');
    console.log('='.repeat(60));
    console.log(`Cleanup complete! Removed ${totalDeleted} duplicate documents.`);
    console.log('='.repeat(60));
    
    // Verify cleanup
    const remainingDuplicates = await AppDataSource.query(`
      SELECT user_id, doc_key, COUNT(*) as cnt
      FROM kyc_documents
      WHERE doc_key IN ('kyc_id_front', 'kyc_id_back', 'kyc_selfie', 'kyc_id_hold')
      GROUP BY user_id, doc_key
      HAVING COUNT(*) > 1
    `);
    
    if (remainingDuplicates.length > 0) {
      console.log('WARNING: Some duplicates remain (likely attached to active sessions):');
      for (const dup of remainingDuplicates) {
        console.log(`  - User ${dup.user_id}, ${dup.doc_key}: ${dup.cnt} copies`);
      }
    } else {
      console.log('No duplicates remaining. All clean!');
    }
    
  } catch (error) {
    console.error('Error during cleanup:', error);
    throw error;
  } finally {
    await AppDataSource.destroy();
  }
}

cleanupDuplicateKycDocuments().catch((error) => {
  console.error('Cleanup script failed:', error);
  process.exit(1);
});
