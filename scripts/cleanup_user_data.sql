-- =====================================================================
-- User Data Cleanup Script for NedAccess
-- =====================================================================
-- This script deletes all application data for a specific user
-- 
-- USAGE: Replace @TARGET_USER_ID with the actual user ID
-- 
-- IMPORTANT: 
-- - This script uses CASCADE deletes where configured
-- - Some manual deletes are included for safety
-- - Review the user ID before running
-- - Consider backing up data first
-- =====================================================================

DECLARE @TARGET_USER_ID NVARCHAR(64) = 'YOUR_USER_ID_HERE'; -- ⚠️ CHANGE THIS

-- Verify user exists
IF NOT EXISTS (SELECT 1 FROM users WHERE id = @TARGET_USER_ID)
BEGIN
    RAISERROR('User ID not found: %s', 16, 1, @TARGET_USER_ID);
    RETURN;
END

PRINT '=====================================================';
PRINT 'Starting cleanup for user: ' + @TARGET_USER_ID;
PRINT '=====================================================';

BEGIN TRANSACTION;

BEGIN TRY
    -- =====================================================
    -- Step 1: Get all application IDs for this user
    -- =====================================================
    DECLARE @ApplicationIds TABLE (application_id BIGINT);
    
    INSERT INTO @ApplicationIds (application_id)
    SELECT id 
    FROM applications 
    WHERE user_id = @TARGET_USER_ID;
    
    DECLARE @AppCount INT = (SELECT COUNT(*) FROM @ApplicationIds);
    PRINT 'Found ' + CAST(@AppCount AS VARCHAR) + ' applications for user';
    
    -- =====================================================
    -- Step 2: Delete workflow data (will cascade to events)
    -- =====================================================
    PRINT 'Deleting workflow instances and events...';
    
    DELETE FROM workflow_instances 
    WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
    
    PRINT '✓ Deleted workflow instances';
    
    -- =====================================================
    -- Step 3: Delete income verifications
    -- =====================================================
    PRINT 'Deleting income verifications...';
    
    DELETE FROM income_verifications 
    WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
    
    PRINT '✓ Deleted income verifications';
    
    -- =====================================================
    -- Step 4: Delete OCR reviews
    -- =====================================================
    PRINT 'Deleting OCR reviews...';
    
    -- Delete OCR reviews (table might be named application_ocr_reviews or ocr_reviews)
    IF OBJECT_ID('application_ocr_reviews', 'U') IS NOT NULL
    BEGIN
        DELETE FROM application_ocr_reviews 
        WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
        PRINT '✓ Deleted application_ocr_reviews';
    END
    
    IF OBJECT_ID('ocr_reviews', 'U') IS NOT NULL
    BEGIN
        DELETE FROM ocr_reviews 
        WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
        PRINT '✓ Deleted ocr_reviews';
    END
    
    -- =====================================================
    -- Step 5: Delete document OCR data
    -- =====================================================
    PRINT 'Deleting document OCR data...';
    
    -- Delete by application_id (newer column) if it exists
    IF COL_LENGTH('document_ocr', 'application_id') IS NOT NULL
    BEGIN
        DELETE FROM document_ocr 
        WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
        PRINT '✓ Deleted document OCR data (via application_id)';
    END
    -- Fallback: Delete by application_document_id (older method)
    ELSE IF COL_LENGTH('document_ocr', 'application_document_id') IS NOT NULL
    BEGIN
        DELETE FROM document_ocr 
        WHERE application_document_id IN (
            SELECT id FROM application_documents 
            WHERE application_id IN (SELECT application_id FROM @ApplicationIds)
        );
        PRINT '✓ Deleted document OCR data (via application_document_id)';
    END
    
    -- =====================================================
    -- Step 6: Delete application documents (cascades OCR if FK exists)
    -- =====================================================
    PRINT 'Deleting application documents...';
    
    DELETE FROM application_documents 
    WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
    
    PRINT '✓ Deleted application documents';
    
    -- =====================================================
    -- Step 7: Delete offers (if table exists)
    -- =====================================================
    IF OBJECT_ID('offers', 'U') IS NOT NULL
    BEGIN
        PRINT 'Deleting offers...';
        
        DELETE FROM offers 
        WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
        
        PRINT '✓ Deleted offers';
    END
    ELSE
    BEGIN
        PRINT 'ℹ Offers table does not exist, skipping';
    END
    
    -- =====================================================
    -- Step 8: Delete application section answers
    -- =====================================================
    PRINT 'Deleting application section answers...';
    
    DELETE FROM application_section_answers 
    WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
    
    PRINT '✓ Deleted application section answers';
    
    -- =====================================================
    -- Step 9: Delete application answers
    -- =====================================================
    PRINT 'Deleting application answers...';
    
    DELETE FROM application_answers 
    WHERE application_id IN (SELECT application_id FROM @ApplicationIds);
    
    PRINT '✓ Deleted application answers';
    
    -- =====================================================
    -- Step 10: Delete document access logs
    -- =====================================================
    IF OBJECT_ID('document_access_logs', 'U') IS NOT NULL
    BEGIN
        PRINT 'Deleting document access logs...';
        
        -- Delete logs for application documents
        DELETE FROM document_access_logs 
        WHERE document_type = 'application_document' 
          AND document_id IN (
              SELECT id FROM application_documents 
              WHERE application_id IN (SELECT application_id FROM @ApplicationIds)
          );
        
        -- Delete logs for KYC documents
        DELETE FROM document_access_logs 
        WHERE document_type = 'kyc_document' 
          AND document_id IN (
              SELECT id FROM kyc_documents 
              WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @TARGET_USER_ID)
          );
        
        -- Delete any logs by this user
        DELETE FROM document_access_logs 
        WHERE user_id = (SELECT id FROM users WHERE id = @TARGET_USER_ID);
        
        PRINT '✓ Deleted document access logs';
    END
    ELSE
    BEGIN
        PRINT 'ℹ Document access logs table does not exist, skipping';
    END
    
    -- =====================================================
    -- Step 11: Delete notifications
    -- =====================================================
    PRINT 'Deleting notifications...';
    
    DELETE FROM notification_deliveries 
    WHERE notification_id IN (
        SELECT id FROM notifications WHERE user_id = @TARGET_USER_ID
    );
    
    DELETE FROM notifications 
    WHERE user_id = @TARGET_USER_ID;
    
    PRINT '✓ Deleted notifications';
    
    -- =====================================================
    -- Step 12: Delete applications (will cascade to dependent tables)
    -- =====================================================
    PRINT 'Deleting applications...';
    
    DELETE FROM applications 
    WHERE user_id = @TARGET_USER_ID;
    
    PRINT '✓ Deleted applications';
    
    -- =====================================================
    -- Step 13: Delete user identity data (must be before KYC sessions)
    -- =====================================================
    PRINT 'Deleting user identity data...';
    
    DELETE FROM identities 
    WHERE user_id = (SELECT id FROM users WHERE id = @TARGET_USER_ID);
    
    PRINT '✓ Deleted identity data';
    
    -- =====================================================
    -- Step 14: Delete KYC-related data
    -- =====================================================
    PRINT 'Deleting KYC sessions and documents...';
    
    -- Get all KYC session IDs for this user
    DECLARE @KycSessionIds TABLE (session_id BIGINT);
    INSERT INTO @KycSessionIds (session_id)
    SELECT id FROM kyc_sessions WHERE user_id = @TARGET_USER_ID;
    
    DECLARE @KycCount INT = (SELECT COUNT(*) FROM @KycSessionIds);
    PRINT 'Found ' + CAST(@KycCount AS VARCHAR) + ' KYC sessions';
    
    -- Delete certificate registry entries (must be deleted before kyc_sessions)
    IF OBJECT_ID('certificate_registry', 'U') IS NOT NULL
    BEGIN
        DELETE FROM certificate_registry 
        WHERE kyc_session_id IN (SELECT session_id FROM @KycSessionIds);
        PRINT '✓ Deleted certificate registry entries';
    END
    
    -- Delete selfie comparisons
    IF OBJECT_ID('selfie_comparisons', 'U') IS NOT NULL
    BEGIN
        DELETE FROM selfie_comparisons 
        WHERE kyc_session_id IN (SELECT session_id FROM @KycSessionIds);
        PRINT '✓ Deleted selfie comparisons';
    END
    
    -- Delete KYC documents
    DELETE FROM kyc_documents 
    WHERE kyc_session_id IN (SELECT session_id FROM @KycSessionIds);
    PRINT '✓ Deleted KYC documents';
    
    -- Delete KYC reviews
    IF OBJECT_ID('kyc_reviews', 'U') IS NOT NULL
    BEGIN
        DELETE FROM kyc_reviews 
        WHERE kyc_session_id IN (SELECT session_id FROM @KycSessionIds);
        PRINT '✓ Deleted KYC reviews';
    END
    
    -- Delete liveness verification sessions
    IF OBJECT_ID('liveness_verification_sessions', 'U') IS NOT NULL
    BEGIN
        DELETE FROM liveness_verification_sessions 
        WHERE user_id = @TARGET_USER_ID;
        PRINT '✓ Deleted liveness verification sessions';
    END
    
    -- Delete KYC sessions
    DELETE FROM kyc_sessions 
    WHERE user_id = @TARGET_USER_ID;
    PRINT '✓ Deleted KYC sessions';
    
    -- =====================================================
    -- Step 15: Delete user profile data
    -- =====================================================
    IF OBJECT_ID('addresses', 'U') IS NOT NULL
    BEGIN
        PRINT 'Deleting addresses...';
        DELETE FROM addresses 
        WHERE user_id = (SELECT id FROM users WHERE id = @TARGET_USER_ID);
        PRINT '✓ Deleted addresses';
    END
    
    IF OBJECT_ID('employment_details', 'U') IS NOT NULL
    BEGIN
        PRINT 'Deleting employment details...';
        DELETE FROM employment_details 
        WHERE user_id = (SELECT id FROM users WHERE id = @TARGET_USER_ID);
        PRINT '✓ Deleted employment details';
    END
    
    IF OBJECT_ID('contact_details', 'U') IS NOT NULL
    BEGIN
        PRINT 'Deleting contact details...';
        DELETE FROM contact_details 
        WHERE user_id = (SELECT id FROM users WHERE id = @TARGET_USER_ID);
        PRINT '✓ Deleted contact details';
    END
    
    -- =====================================================
    -- Step 16: Optional - Delete audit logs
    -- =====================================================
    -- Uncomment if you want to delete audit logs (useful for debugging)
    /*
    PRINT 'Deleting audit logs...';
    
    DELETE FROM audit_log 
    WHERE actor_id = @TARGET_USER_ID 
       OR (resource_type = 'application' 
           AND resource_id IN (SELECT CAST(application_id AS VARCHAR) FROM @ApplicationIds));
    
    PRINT '✓ Deleted audit logs';
    */
    
    -- =====================================================================
    -- Step 17: Reset KYC status flags in users table
    -- =====================================================================
    PRINT 'Resetting KYC status for user...';
    
    UPDATE users 
    SET 
        kyc_status = 'NONE',
        kyc_passed_at = NULL,
        kyc_valid_until = NULL,
        last_kyc_session_id = NULL
    WHERE id = @TARGET_USER_ID;
    
    PRINT '✓ KYC status reset to NONE (user will need to complete KYC again)';
    
    PRINT '=====================================================';
    PRINT 'Cleanup completed successfully for user: ' + @TARGET_USER_ID;
    PRINT '=====================================================';
    
    -- ⚠️ COMMITTING CHANGES - Data will be permanently deleted
    COMMIT TRANSACTION;
    
    PRINT '✅ TRANSACTION COMMITTED - Data has been permanently deleted';

END TRY
BEGIN CATCH
    ROLLBACK TRANSACTION;
    
    DECLARE @ErrorMessage NVARCHAR(4000) = ERROR_MESSAGE();
    DECLARE @ErrorSeverity INT = ERROR_SEVERITY();
    DECLARE @ErrorState INT = ERROR_STATE();
    
    PRINT '=====================================================';
    PRINT 'ERROR OCCURRED - Transaction rolled back';
    PRINT 'Error: ' + @ErrorMessage;
    PRINT '=====================================================';
    
    RAISERROR(@ErrorMessage, @ErrorSeverity, @ErrorState);
END CATCH;

-- =====================================================================
-- Verification Queries (run after committing)
-- =====================================================================
/*
-- Check remaining data for user (should all be 0 after cleanup)
SELECT 'applications' as table_name, COUNT(*) as count 
FROM applications WHERE user_id = @TARGET_USER_ID
UNION ALL
SELECT 'application_answers', COUNT(*) 
FROM application_answers WHERE application_id IN (SELECT id FROM applications WHERE user_id = @TARGET_USER_ID)
UNION ALL
SELECT 'application_documents', COUNT(*) 
FROM application_documents WHERE application_id IN (SELECT id FROM applications WHERE user_id = @TARGET_USER_ID)
UNION ALL
SELECT 'workflow_instances', COUNT(*) 
FROM workflow_instances WHERE user_id = @TARGET_USER_ID
UNION ALL
SELECT 'kyc_sessions', COUNT(*) 
FROM kyc_sessions WHERE user_id = @TARGET_USER_ID
UNION ALL
SELECT 'kyc_documents', COUNT(*) 
FROM kyc_documents WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @TARGET_USER_ID)
UNION ALL
SELECT 'identities', COUNT(*) 
FROM identities WHERE user_id = (SELECT id FROM users WHERE id = @TARGET_USER_ID)
UNION ALL
SELECT 'income_verifications', COUNT(*) 
FROM income_verifications WHERE application_id IN (SELECT id FROM applications WHERE user_id = @TARGET_USER_ID)
UNION ALL
SELECT 'document_ocr', COUNT(*) 
FROM document_ocr WHERE application_id IN (SELECT id FROM applications WHERE user_id = @TARGET_USER_ID)
  OR (application_id IS NULL AND application_document_id IN (
    SELECT id FROM application_documents WHERE application_id IN (SELECT id FROM applications WHERE user_id = @TARGET_USER_ID)
  ))
UNION ALL
SELECT 'notifications', COUNT(*) 
FROM notifications WHERE user_id = @TARGET_USER_ID;

-- Check KYC status has been reset
SELECT 
    id,
    email,
    kyc_status, 
    kyc_passed_at, 
    kyc_valid_until, 
    last_kyc_session_id
FROM users 
WHERE id = @TARGET_USER_ID;
-- Expected: kyc_status = 'NONE', all other KYC fields = NULL
*/
