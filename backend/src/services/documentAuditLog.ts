/**
 * Document Audit Log Service
 * 
 * Logs all document access attempts for compliance and security monitoring.
 * Creates audit trails for downloads, views, and access denials.
 */

import { documentAccessLogs as QDocumentAccessLogs } from '../queries';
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
    await QDocumentAccessLogs.insertDocumentAccessLog({
      documentType: data.documentType,
      documentId: data.documentId,
      userId: data.userId ?? null,
      apiKeyId: data.apiKeyId ?? null,
      accessMethod: data.accessMethod,
      ipAddress: data.ipAddress ?? null,
      userAgent: data.userAgent ?? null,
      status: data.status,
      errorMessage: data.errorMessage ?? null,
      disposition: data.disposition ?? null,
    });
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
  return QDocumentAccessLogs.getDocumentAccessLogsByDocument(documentType, documentId, limit);
}

/**
 * Get document access count for a user
 */
export async function getUserDocumentAccessCount(
  userId: number,
  documentType?: DocumentType,
  since?: Date
): Promise<number> {
  return QDocumentAccessLogs.getUserDocumentAccessCount(userId, documentType, since);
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
  return QDocumentAccessLogs.getFailedAccessAttempts(ipAddress, userId, since, limit);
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
  const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  return QDocumentAccessLogs.deleteOldAuditLogs(cutoffDate);
}
