/**
 * Document Audit Log Service
 * 
 * Logs all document access attempts for compliance and security monitoring.
 * Creates audit trails for downloads, views, and access denials.
 */

import { AppDataSource } from '../config/typeorm.ops';
import type { Request } from 'express';

export type DocumentType = 'application_document' | 'kyc_document' | 'agent_application_document';
export type AccessMethod = 'direct' | 'signed_url' | 'api_key';
export type AccessStatus = 'success' | 'forbidden' | 'not_found' | 'error' | 'expired';
export type Disposition = 'inline' | 'attachment';

export interface DocumentAccessLogData {
  documentType: DocumentType;
  documentId: number;
  userId?: number;
  apiKeyId?: number;
  accessMethod: AccessMethod;
  ipAddress?: string;
  userAgent?: string;
  status: AccessStatus;
  errorMessage?: string;
  disposition?: Disposition;
}

/**
 * Extract IP address from request
 * Handles proxied requests and various IP header formats
 */
function getIpAddress(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    const forwardedStr = typeof forwarded === 'string' ? forwarded : (forwarded[0] || '');
    const ips = forwardedStr.split(',');
    const firstIp = ips[0];
    return firstIp ? firstIp.trim() : 'unknown';
  }
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * Extract user agent from request
 */
function getUserAgent(req: Request): string {
  return req.headers['user-agent'] || 'unknown';
}

/**
 * Log document access attempt
 */
export async function logDocumentAccess(data: DocumentAccessLogData): Promise<void> {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    await AppDataSource.query(
      `INSERT INTO document_access_logs (
        document_type,
        document_id,
        user_id,
        api_key_id,
        access_method,
        ip_address,
        user_agent,
        status,
        error_message,
        disposition,
        created_at
      ) VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, GETUTCDATE())`,
      [
        data.documentType,
        data.documentId,
        data.userId || null,
        data.apiKeyId || null,
        data.accessMethod,
        data.ipAddress || null,
        data.userAgent || null,
        data.status,
        data.errorMessage || null,
        data.disposition || null,
      ]
    );
  } catch (error) {
    // Log but don't throw - audit logging failures shouldn't break document access
    console.error('[DocumentAuditLog] Failed to log document access:', error);
  }
}

/**
 * Log successful document access from HTTP request
 */
export async function logDocumentAccessFromRequest(
  req: Request,
  documentType: DocumentType,
  documentId: number,
  accessMethod: AccessMethod,
  disposition: Disposition = 'inline'
): Promise<void> {
  const userId = (req.user as any)?.id;
  const apiKeyId = (req as any).apiKeyId;

  await logDocumentAccess({
    documentType,
    documentId,
    userId,
    apiKeyId,
    accessMethod,
    ipAddress: getIpAddress(req),
    userAgent: getUserAgent(req),
    status: 'success',
    disposition,
  });
}

/**
 * Log failed document access from HTTP request
 */
export async function logDocumentAccessFailure(
  req: Request,
  documentType: DocumentType,
  documentId: number,
  accessMethod: AccessMethod,
  status: AccessStatus,
  errorMessage?: string
): Promise<void> {
  const userId = (req.user as any)?.id;
  const apiKeyId = (req as any).apiKeyId;

  const logData: any = {
    documentType,
    documentId,
    accessMethod,
    status,
  };
  if (userId !== undefined) logData.userId = userId;
  if (apiKeyId !== undefined) logData.apiKeyId = apiKeyId;
  const ipAddr = getIpAddress(req);
  if (ipAddr) logData.ipAddress = ipAddr;
  const ua = getUserAgent(req);
  if (ua) logData.userAgent = ua;
  if (errorMessage !== undefined && errorMessage !== null) {
    logData.errorMessage = errorMessage;
  }
  await logDocumentAccess(logData);
}

/**
 * Get document access logs for a specific document
 */
export async function getDocumentAccessLogs(
  documentType: DocumentType,
  documentId: number,
  limit: number = 100
): Promise<any[]> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const logs = await AppDataSource.query(
    `SELECT TOP ${limit}
      id,
      document_type,
      document_id,
      user_id,
      api_key_id,
      access_method,
      ip_address,
      user_agent,
      status,
      error_message,
      disposition,
      created_at
    FROM document_access_logs
    WHERE document_type = @0 AND document_id = @1
    ORDER BY created_at DESC`,
    [documentType, documentId]
  );

  return logs;
}

/**
 * Get document access count for a user
 */
export async function getUserDocumentAccessCount(
  userId: number,
  documentType?: DocumentType,
  since?: Date
): Promise<number> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  let query = 'SELECT COUNT(*) as count FROM document_access_logs WHERE user_id = @0';
  const params: any[] = [userId];

  if (documentType) {
    query += ' AND document_type = @1';
    params.push(documentType);
  }

  if (since) {
    query += ` AND created_at >= @${params.length}`;
    params.push(since);
  }

  const result = await AppDataSource.query(query, params);
  return result[0]?.count || 0;
}

/**
 * Get failed access attempts for security monitoring
 */
export async function getFailedAccessAttempts(
  ipAddress?: string,
  userId?: number,
  since?: Date,
  limit: number = 100
): Promise<any[]> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  let query = `SELECT TOP ${limit}
    id,
    document_type,
    document_id,
    user_id,
    api_key_id,
    access_method,
    ip_address,
    user_agent,
    status,
    error_message,
    created_at
  FROM document_access_logs
  WHERE status IN ('forbidden', 'error')`;
  
  const params: any[] = [];

  if (ipAddress) {
    query += ` AND ip_address = @${params.length}`;
    params.push(ipAddress);
  }

  if (userId) {
    query += ` AND user_id = @${params.length}`;
    params.push(userId);
  }

  if (since) {
    query += ` AND created_at >= @${params.length}`;
    params.push(since);
  }

  query += ' ORDER BY created_at DESC';

  const logs = await AppDataSource.query(query, params);
  return logs;
}

/**
 * Check if IP address is rate limited based on failed attempts
 */
export async function isIpRateLimited(ipAddress: string, threshold: number = 10, windowMinutes: number = 15): Promise<boolean> {
  const since = new Date(Date.now() - windowMinutes * 60 * 1000);
  const failedAttempts = await getFailedAccessAttempts(ipAddress, undefined, since);
  return failedAttempts.length >= threshold;
}

/**
 * Clean up old audit logs (for compliance/retention policies)
 * Call this periodically to maintain audit log size
 */
export async function cleanupOldAuditLogs(retentionDays: number = 90): Promise<number> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  const result = await AppDataSource.query(
    'DELETE FROM document_access_logs WHERE created_at < @0',
    [cutoffDate]
  );

  return result.rowsAffected || 0;
}

