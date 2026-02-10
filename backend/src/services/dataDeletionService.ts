import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import { audit } from './audit';
import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env';

/**
 * Soft delete a user account (GDPR Right to Erasure)
 * Anonymizes PII, marks as deleted, but keeps anonymized audit trail for compliance
 */
export async function softDeleteUser(params: {
  userId: string | number;
  passwordHash: string; // For verification
  ipAddress?: string | null;
}): Promise<void> {
  const userId = String(params.userId);
  const connection = AppDataSource;

  if (!connection.isInitialized) {
    await connection.initialize();
  }

  const queryRunner = connection.createQueryRunner();
  await queryRunner.connect();
  await queryRunner.startTransaction();

  try {
    // 1. Check for active applications (block deletion if any)
    const activeApps = await queryRunner.query(
      `SELECT COUNT(*) as count FROM applications 
       WHERE user_id = @0 AND status IN ('DRAFT', 'SUBMITTED', 'PENDING_CORRECTION', 'UNDER_REVIEW')`,
      [userId]
    );

    if (activeApps[0]?.count > 0) {
      throw new Error('Cannot delete account with active applications. Please complete or cancel all applications first.');
    }

    // 1.5. Store deletion metadata for possible restoration
    const originalUserData = await queryRunner.query(
      'SELECT email, cell_phone FROM users WHERE id = @0',
      [userId]
    );
    const originalEmail = originalUserData[0]?.email;
    const originalCellPhone = originalUserData[0]?.cell_phone;

    await queryRunner.query(
      `INSERT INTO user_deletion_history 
       (deleted_user_id, original_email, original_cell_phone, deletion_reason, deleted_by_user_id, deleted_by_ip)
       VALUES (@0, @1, @2, @3, @4, @5)`,
      [userId, originalEmail, originalCellPhone, 'User requested account deletion', userId, params.ipAddress]
    );

    // 2. Anonymize user record
    const anonymizedEmail = `deleted_user_${userId}@deleted.local`;
    await queryRunner.query(
      `UPDATE users 
       SET email = @1,
           cell_phone = NULL,
           deleted_at = GETUTCDATE()
       WHERE id = @0`,
      [userId, anonymizedEmail]
    );

    // 3. Anonymize identity records
    await queryRunner.query(
      `UPDATE identities 
       SET id_number = NULL,
           first_name = 'DELETED',
           last_name = 'USER',
           middle_name = NULL
       WHERE user_id = @0`,
      [userId]
    );

    // 4. Delete contact details
    await queryRunner.query('DELETE FROM contact_details WHERE user_id = @0', [userId]);

    // 5. Delete addresses (or anonymize - keeping for now as addresses may be needed for compliance)
    // For GDPR, we can anonymize instead of delete
    await queryRunner.query(
      `UPDATE addresses 
       SET address_line_1 = 'DELETED',
           address_line_2 = NULL,
           street_name = NULL,
           street_number = NULL,
           building_name = NULL,
           unit_number = NULL
       WHERE user_id = @0`,
      [userId]
    );

    // 6. Anonymize employment details
    await queryRunner.query(
      `UPDATE employment_details 
       SET employer_name = NULL,
           occupation = NULL,
           total_monthly_income = NULL
       WHERE user_id = @0`,
      [userId]
    );

    // 7. Delete KYC documents (file blobs from S3 and database)
    await deleteKycDocuments(userId, queryRunner);

    // 8. Anonymize KYC sessions (keep for audit, but remove PII)
    await queryRunner.query(
      `UPDATE kyc_sessions 
       SET id_front_doc_id = NULL,
           id_back_doc_id = NULL,
           selfie_doc_id = NULL,
           id_hold_doc_id = NULL,
           notes = 'User account deleted'
       WHERE user_id = @0`,
      [userId]
    );

    // 9. Anonymize applications (keep for compliance, remove PII from answers)
    const applications = await queryRunner.query('SELECT id FROM applications WHERE user_id = @0', [userId]);
    for (const app of applications) {
      // Anonymize answers that contain PII
      await queryRunner.query(
        `UPDATE application_answers 
         SET field_value = NULL 
         WHERE application_id = @0 
           AND (field_key LIKE '%email%' OR field_key LIKE '%phone%' OR field_key LIKE '%name%' OR field_key LIKE '%id_number%')`,
        [app.id]
      );
    }

    // 10. Delete user consents (no longer relevant)
    await queryRunner.query('DELETE FROM user_consents WHERE user_id = @0', [userId]);

    // 11. Revoke all user tokens to immediately invalidate sessions
    const { revokeAllUserTokens } = await import('./tokenRevocation');
    await revokeAllUserTokens(userId, {
      reason: 'account_deleted',
      revokedBy: userId,
      ipAddress: params.ipAddress || undefined,
    });

    // Commit transaction
    await queryRunner.commitTransaction();
    
    // Send confirmation email BEFORE anonymizing
    const userEmail = await queryRunner.query('SELECT email FROM users WHERE id = @0', [userId]);
    const emailAddress = userEmail[0]?.email;

    // Log deletion in audit (separate from transaction)
    await audit({
      actorId: userId,
      action: 'data_subject_rights.account_deleted',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: params.ipAddress || null,
      meta: { deletionType: 'soft_delete', anonymized: true },
    });
    
    // Send confirmation email
    if (emailAddress && !emailAddress.includes('@deleted.local')) {
      try {
        const { renderAccountDeleted } = await import('./emailTemplates');
        const { sendMail } = await import('./mailer');
        const { config } = await import('../config/config');
        const { env } = await import('../config/env');
        
        const emailContent = await renderAccountDeleted();
        
        await sendMail({
          to: emailAddress,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text,
          from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
        });
        
        logger.info(`[DataDeletion] Sent confirmation email to ${emailAddress}`, { userId });
      } catch (emailError) {
        logger.warn(`[DataDeletion] Failed to send confirmation email`, { error: emailError, userId });
        // Don't fail deletion if email fails
      }
    }

    logger.info(`[DataDeletion] Soft deleted user ${userId}`, { userId });
  } catch (error: any) {
    await queryRunner.rollbackTransaction();
    logger.error(`[DataDeletion] Failed to soft delete user ${userId}`, { error, userId });
    throw error;
  } finally {
    await queryRunner.release();
  }
}

/**
 * Delete KYC documents from S3 and database
 */
async function deleteKycDocuments(userId: string, queryRunner: any): Promise<void> {
  try {
    // Get all KYC documents for user
    const documents = await queryRunner.query(
      `SELECT id, file_path FROM kyc_documents WHERE user_id = @0`,
      [userId]
    );

    // Delete from S3 if file_path exists
    if (documents.length > 0 && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
      try {
        const s3Client = new S3Client({
          region: env.AWS_REGION || 'us-east-1',
          credentials: {
            accessKeyId: env.AWS_ACCESS_KEY_ID,
            secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
          },
        });

        for (const doc of documents) {
          if (doc.file_path) {
            try {
              // Extract bucket and key from S3 path (format: s3://bucket/key)
              const s3Match = doc.file_path.match(/^s3:\/\/([^\/]+)\/(.+)$/);
              if (s3Match) {
                const [, bucket, key] = s3Match;
                await s3Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
                logger.info(`[DataDeletion] Deleted KYC document from S3: ${doc.file_path}`);
              }
            } catch (s3Error: any) {
              logger.warn(`[DataDeletion] Failed to delete document from S3: ${doc.file_path}`, { error: s3Error });
              // Continue with other documents
            }
          }
        }
      } catch (s3Error: any) {
        logger.warn(`[DataDeletion] Failed to initialize S3 client for document deletion`, { error: s3Error });
        // Continue with database deletion
      }
    }

    // Delete from database
    await queryRunner.query('DELETE FROM kyc_documents WHERE user_id = @0', [userId]);
  } catch (error: any) {
    logger.warn(`[DataDeletion] Failed to delete KYC documents for user ${userId}`, { error });
    // Don't fail the entire deletion if document deletion fails
  }
}

/**
 * Verify password before deletion
 */
export async function verifyPasswordForDeletion(
  userId: string | number,
  password: string
): Promise<boolean> {
  const { users: QUsers } = await import('../queries');
  const userResult = await QUsers.getUserPasswordAndPayTodayId(String(userId));
  
  if (!userResult || userResult.length === 0) {
    return false;
  }

  const user = userResult[0];
  
  // Check if user has PayToday ID (external auth - password check not applicable)
  if (user.paytoday_user_id) {
    // For PayToday users, we can't verify password locally
    // In production, you might want to verify via PayToday API or require additional verification
    return true; // Allow deletion for PayToday users (they've authenticated via PayToday)
  }

  // Verify password hash
  const bcrypt = await import('bcryptjs');
  return await bcrypt.compare(password, user.password_hash);
}

/**
 * Check if user can be deleted (no active applications, no legal holds)
 */
export async function canDeleteUser(userId: string | number): Promise<{
  canDelete: boolean;
  reason?: string;
  activeApplications?: number;
}> {
  const connection = AppDataSource;
  if (!connection.isInitialized) {
    await connection.initialize();
  }

  // Check for active applications
  const activeApps = await connection.query(
    `SELECT COUNT(*) as count FROM applications 
     WHERE user_id = @0 AND status IN ('DRAFT', 'SUBMITTED', 'PENDING_CORRECTION', 'UNDER_REVIEW')`,
    [userId]
  );

  const activeCount = activeApps[0]?.count || 0;

  if (activeCount > 0) {
    return {
      canDelete: false,
      reason: `You have ${activeCount} active application(s). Please complete or cancel them before deleting your account.`,
      activeApplications: activeCount,
    };
  }

  // Check if already deleted
  const userCheck = await connection.query(
    `SELECT TOP 1 deleted_at FROM users WHERE id = @0`,
    [userId]
  );

  if (userCheck.length > 0 && userCheck[0].deleted_at) {
    return {
      canDelete: false,
      reason: 'Account has already been deleted.',
    };
  }

  return {
    canDelete: true,
  };
}
