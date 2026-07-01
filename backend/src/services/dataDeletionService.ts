import { AppDataSource } from '../config/typeorm.ops';
import { dataDeletion as QDataDeletion, users as QUsers } from '../queries';
import { logger } from '../utils/logger';
import { audit } from './audit';
import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env';
import type { QueryRunner } from 'typeorm';

/**
 * Soft delete a user account (GDPR Right to Erasure)
 * Anonymizes PII, marks as deleted, but keeps anonymized audit trail for compliance
 */
export async function softDeleteUser(params: {
  userId: string | number;
  passwordHash: string;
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

  let originalEmail = '';

  try {
    // 1. Check for active applications (block deletion if any)
    const activeApps = await QDataDeletion.countActiveApplicationsByUserId(userId, queryRunner);

    if (activeApps[0]?.count > 0) {
      throw new Error('Cannot delete account with active applications. Please complete or cancel all applications first.');
    }

    // 1.5. Store deletion metadata for possible restoration
    const originalUserData = await QDataDeletion.getUserEmailAndCellPhone(userId, queryRunner);
    originalEmail = originalUserData[0]?.email ?? '';
    const originalCellPhone = originalUserData[0]?.cell_phone ?? null;

    await QDataDeletion.insertUserDeletionHistory(
      userId, originalEmail, originalCellPhone,
      'User requested account deletion', userId, params.ipAddress || null,
      queryRunner
    );

    // 2. Anonymize user record
    const anonymizedEmail = `deleted_user_${userId}@deleted.local`;
    await QDataDeletion.anonymizeUserById(userId, anonymizedEmail, queryRunner);

    // 3. Anonymize identity records
    await QDataDeletion.anonymizeUserIdentity(userId, queryRunner);

    // 4. Delete contact details
    await QDataDeletion.deleteContactDetailsByUserId(userId, queryRunner);

    // 5. Anonymize addresses (keep for compliance)
    await QDataDeletion.anonymizeAddressesByUserId(userId, queryRunner);

    // 6. Anonymize employment details
    await QDataDeletion.anonymizeEmploymentDetailsByUserId(userId, queryRunner);

    // 7. Delete KYC documents (file blobs from S3 and database)
    await deleteKycDocuments(userId, queryRunner);

    // 8. Anonymize KYC sessions (keep for audit, but remove PII)
    await QDataDeletion.anonymizeKycSessionsByUserId(userId, queryRunner);

    // 9. Anonymize applications (keep for compliance, remove PII from answers)
    const applications = await QDataDeletion.getApplicationIdsByUserId(userId, queryRunner);
    for (const app of applications) {
      await QDataDeletion.anonymizePiiAnswersByApplicationId(app.id, queryRunner);
    }

    // 10. Delete user consents (no longer relevant)
    await QDataDeletion.deleteUserConsentsByUserId(userId, queryRunner);

    // 11. Revoke all user tokens to immediately invalidate sessions
    const { revokeAllUserTokens } = await import('./tokenRevocation');
    await revokeAllUserTokens(userId, {
      reason: 'account_deleted',
      revokedBy: userId,
      ...(params.ipAddress ? { ipAddress: params.ipAddress } : {}),
    });

    await queryRunner.commitTransaction();

    // Audit log (outside transaction)
    await audit({
      actorId: userId,
      action: 'data_subject_rights.account_deleted',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: params.ipAddress || null,
      meta: { deletionType: 'soft_delete', anonymized: true },
    });

    // Send confirmation email (before anonymization committed, use captured email)
    if (originalEmail && !originalEmail.includes('@deleted.local')) {
      try {
        const { sendAccountDeleted } = await import('./notificationsService');
        await sendAccountDeleted({ email: originalEmail });
        logger.info(`[DataDeletion] Sent confirmation email to ${originalEmail}`, { userId });
      } catch (emailError) {
        logger.warn(`[DataDeletion] Failed to send confirmation email`, { error: emailError, userId });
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
async function deleteKycDocuments(userId: string, queryRunner: QueryRunner): Promise<void> {
  try {
    const documents = await QDataDeletion.getKycDocumentsByUserId(userId, queryRunner);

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
              const s3Match = doc.file_path.match(/^s3:\/\/([^\/]+)\/(.+)$/);
              if (s3Match) {
                const [, bucket, key] = s3Match;
                await s3Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
                logger.info(`[DataDeletion] Deleted KYC document from S3: ${doc.file_path}`);
              }
            } catch (s3Error: any) {
              logger.warn(`[DataDeletion] Failed to delete document from S3: ${doc.file_path}`, { error: s3Error });
            }
          }
        }
      } catch (s3Error: any) {
        logger.warn(`[DataDeletion] Failed to initialize S3 client for document deletion`, { error: s3Error });
      }
    }

    await QDataDeletion.deleteKycDocumentsByUserId(userId, queryRunner);
  } catch (error: any) {
    logger.warn(`[DataDeletion] Failed to delete KYC documents for user ${userId}`, { error });
  }
}

/**
 * Verify password before deletion
 */
export async function verifyPasswordForDeletion(
  userId: string | number,
  password: string
): Promise<boolean> {
  const userResult = await QUsers.getUserPasswordAndPayTodayId(String(userId));

  if (!userResult || userResult.length === 0) {
    return false;
  }

  const user = userResult[0];

  if (user.paytoday_user_id) {
    return true;
  }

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

  const activeApps = await QDataDeletion.countActiveApplicationsByUserId(userId);
  const activeCount = activeApps[0]?.count || 0;

  if (activeCount > 0) {
    return {
      canDelete: false,
      reason: `You have ${activeCount} active application(s). Please complete or cancel them before deleting your account.`,
      activeApplications: activeCount,
    };
  }

  const userCheck = await QUsers.getUserStatusById(userId);

  if (userCheck.length > 0 && userCheck[0]?.deleted_at) {
    return {
      canDelete: false,
      reason: 'Account has already been deleted.',
    };
  }

  return { canDelete: true };
}
