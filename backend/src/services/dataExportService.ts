import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { randomBytes } from 'crypto';
import { logger } from '../utils/logger';
import { AppDataSource } from '../config/typeorm.ops';
import {
  users as QUsers,
  identities as QIdentities,
  contactDetails as QContactDetails,
  addresses as QAddresses,
  employmentDetails as QEmploymentDetails,
  kycSessions as QKycSessions,
  kycDocuments as QKycDocuments,
  applications as QApplications,
  userConsents as QUserConsents,
} from '../queries';

export interface UserDataExport {
  exportId: string;
  userId: number;
  requestedAt: string;
  expiresAt: string;
  filePath: string;
  fileSize: number;
  status: 'PENDING' | 'COMPLETED' | 'EXPIRED' | 'FAILED';
}

/**
 * Generate comprehensive data export for a user
 * Includes: profile, identity, contact, addresses, employment, KYC sessions, applications, consents, audit logs
 */
export async function generateUserDataExport(userId: string | number): Promise<{
  exportId: string;
  filePath: string;
  fileSize: number;
  expiresAt: Date;
}> {
  const exportId = `export_${Date.now()}_${randomBytes(8).toString('hex')}`;
  const tmpDir = join(tmpdir(), `data-export-${exportId}`);
  const filePath = join(tmpDir, `user_data_export_${userId}.json`);

  try {
    await fs.mkdir(tmpDir, { recursive: true });

    logger.info(`[DataExport] Starting export for user ${userId}`, { exportId, userId: String(userId) });

    // Gather all user data
    const exportData = await gatherUserData(userId);

    // Write to JSON file
    const jsonContent = JSON.stringify(exportData, null, 2);
    await fs.writeFile(filePath, jsonContent, 'utf-8');

    const stats = await fs.stat(filePath);
    const fileSize = stats.size;

    // Set expiration (24 hours from now)
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    logger.info(`[DataExport] Export completed for user ${userId}`, {
      exportId,
      userId: String(userId),
      fileSize,
      expiresAt,
    });

    return {
      exportId,
      filePath,
      fileSize,
      expiresAt,
    };
  } catch (error) {
    logger.error(`[DataExport] Failed to generate export for user ${userId}`, { error, exportId });
    throw error;
  }
}

/**
 * Gather all user data for export
 */
async function gatherUserData(userId: string | number): Promise<any> {
  // Get user basic info
  const userResult = await QUsers.getUserCompleteProfile(String(userId));
  const [user] = userResult || [];

  if (!user) {
    throw new Error(`User ${userId} not found`);
  }

  // Get identity
  const identityResult = await QIdentities.getIdentityForProfile(String(userId));
  const [identity] = identityResult || [];

  // Get contact details
  const contactResult = await QContactDetails.getContactDetailsByUserId(String(userId));
  const [contact] = contactResult || [];

  // Get addresses
  const addresses = await QAddresses.getAddressesByUserId(Number(userId));

  // Get employment
  const employment = await QEmploymentDetails.getEmploymentDetailsByUserId(Number(userId));
  const employmentData = Array.isArray(employment) && employment.length > 0 ? employment[0] : null;

  // Get KYC sessions (metadata only, not file blobs)
  const kycSessionsResult = await QKycSessions.getKycSessionsByUserId(Number(userId));
  const kycSessions = kycSessionsResult || [];

  // Get KYC documents (metadata only)
  const kycDocumentsResult = await QKycDocuments.getKycDocumentsByUserId(Number(userId));
  const kycDocuments = kycDocumentsResult || [];

  // Get applications
  const applications = await QApplications.getApplicationsByUserId(Number(userId));

  // Get application details for each application
  const applicationsWithDetails = await Promise.all(
    applications.map(async (app: any) => {
      const answers = await QApplications.getApplicationAnswersForExport(app.id, 'application_answers');
      const sections = await QApplications.getApplicationSectionAnswersForExport(app.id);
      const documents = await QApplications.getApplicationDocumentsForExport(app.id);

      return {
        ...app,
        answers: answers.map((a: any) => ({
          field_key: a.field_key,
          field_value: a.value_json,
        })),
        sections: sections.map((s: any) => ({
          section_key: s.section_key,
          section_data: s.section_data,
        })),
        documents: documents.map((d: any) => ({
          doc_key: d.doc_key,
          mime_type: d.mime_type,
          size_bytes: d.size_bytes,
          created_at: d.created_at,
          // Exclude file_path for security
        })),
      };
    })
  );

  // Get consents
  const consents = await QUserConsents.getUserConsents(String(userId));

  // Get audit logs (user's own actions only)
  const auditLogs = await getUserAuditLogs(String(userId));

  return {
    exportMetadata: {
      exportedAt: new Date().toISOString(),
      userId: Number(userId),
      exportVersion: '1.0',
    },
    user: {
      id: user.id,
      email: user.email,
      cellPhone: user.cell_phone,
      roles: Array.isArray(user.roles) ? user.roles : JSON.parse(user.roles || '[]'),
      kycStatus: user.kyc_status,
      kycPassedAt: user.kyc_passed_at,
      kycValidUntil: user.kyc_valid_until,
      emailVerifiedAt: user.email_verified_at,
      createdAt: user.created_at,
      updatedAt: user.updated_at,
      // Exclude password_hash and other sensitive fields
    },
    identity: identity || null,
    contact: contact || null,
    addresses: addresses || [],
    employment: employmentData || null,
    kycSessions: (kycSessions || []).map((session: any) => ({
      id: session.id,
      status: session.status,
      document_type: session.document_type,
      created_at: session.created_at,
      updated_at: session.updated_at,
      // Exclude document IDs and file references
    })),
    kycDocuments: (kycDocuments || []).map((doc: any) => ({
      id: doc.id,
      doc_key: doc.doc_key,
      mime_type: doc.mime_type,
      size_bytes: doc.size_bytes,
      created_at: doc.created_at,
      // Exclude file_path and S3 keys
    })),
    applications: applicationsWithDetails,
    consents: (consents || []).map((c: any) => ({
      consent_type: c.consent_type,
      consent_given: c.consent_given,
      consent_version: c.consent_version,
      consented_at: c.consented_at,
      withdrawn_at: c.withdrawn_at,
      // Exclude IP address and user agent for privacy
    })),
    auditLogs: auditLogs,
  };
}

/**
 * Get user's audit logs (their own actions only)
 */
async function getUserAuditLogs(userId: string): Promise<any[]> {
  try {
    const { LogsDataSource } = await import('../config/typeorm.logs');
    if (!LogsDataSource.isInitialized) {
      await LogsDataSource.initialize();
    }

    const result = await LogsDataSource.query(
      `SELECT 
        id,
        actor_id,
        action,
        resource_type,
        resource_id,
        application_id,
        ip,
        created_at
      FROM audit_logs 
      WHERE actor_id = @0 
      ORDER BY created_at DESC 
      LIMIT 1000`,
      [userId]
    );

    return result.map((log: any) => ({
      action: log.action,
      resource_type: log.resource_type,
      resource_id: log.resource_id,
      application_id: log.application_id,
      created_at: log.created_at,
      // Exclude IP address and meta for privacy
    }));
  } catch (error) {
    logger.warn(`[DataExport] Failed to fetch audit logs for user ${userId}`, { error });
    return [];
  }
}

/**
 * Store export metadata in database (for tracking and expiration)
 */
export async function storeExportMetadata(params: {
  exportId: string;
  userId: number;
  filePath: string;
  fileSize: number;
  expiresAt: Date;
}): Promise<void> {
  // For now, we'll use a simple file-based approach
  // In production, you might want to store this in a database table
  const metadataPath = join(tmpdir(), `export-metadata-${params.exportId}.json`);
  await fs.writeFile(
    metadataPath,
    JSON.stringify({
      exportId: params.exportId,
      userId: params.userId,
      filePath: params.filePath,
      fileSize: params.fileSize,
      expiresAt: params.expiresAt.toISOString(),
      status: 'COMPLETED',
    }),
    'utf-8'
  );
}

/**
 * Get export metadata
 */
export async function getExportMetadata(exportId: string): Promise<UserDataExport | null> {
  try {
    const metadataPath = join(tmpdir(), `export-metadata-${exportId}.json`);
    const content = await fs.readFile(metadataPath, 'utf-8');
    const metadata = JSON.parse(content);

    // Check if expired
    if (new Date(metadata.expiresAt) < new Date()) {
      return {
        ...metadata,
        status: 'EXPIRED',
      };
    }

    return {
      ...metadata,
      status: 'COMPLETED',
    };
  } catch (error) {
    logger.warn(`[DataExport] Failed to get export metadata for ${exportId}`, { error });
    return null;
  }
}

/**
 * Clean up expired exports
 */
export async function cleanupExpiredExports(): Promise<void> {
  try {
    const tmpDir = tmpdir();
    const files = await fs.readdir(tmpDir);

    for (const file of files) {
      if (file.startsWith('export-metadata-')) {
        try {
          const metadataPath = join(tmpDir, file);
          const content = await fs.readFile(metadataPath, 'utf-8');
          const metadata = JSON.parse(content);

          if (new Date(metadata.expiresAt) < new Date()) {
            // Delete metadata file
            await fs.unlink(metadataPath);

            // Delete export file if it exists
            try {
              await fs.unlink(metadata.filePath);
            } catch {
              // File may already be deleted
            }

            logger.info(`[DataExport] Cleaned up expired export ${metadata.exportId}`);
          }
        } catch (error) {
          // Skip files that can't be read
          logger.warn(`[DataExport] Failed to process export file ${file}`, { error });
        }
      }
    }
  } catch (error) {
    logger.error('[DataExport] Failed to cleanup expired exports', { error });
  }
}
