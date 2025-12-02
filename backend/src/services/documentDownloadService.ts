/**
 * Centralized Document Download Service
 * 
 * Handles secure document streaming, signed URL generation, and access control.
 * Integrates with audit logging and supports multiple storage backends.
 */

import { Response } from 'express';
import crypto from 'crypto';
import fs from 'node:fs';
import { AppDataSource } from '../config/typeorm.ops';
import { decryptPath } from './paths';
import { config } from '../config/config';
import type { DocumentType, Disposition } from './documentAuditLog';

export interface Document {
  id: number;
  filePath?: string;
  fileContent?: Buffer;
  mimeType: string;
  originalFilename?: string;
  sizeBytes?: number;
  applicationId?: number;
}

export interface StreamOptions {
  disposition: Disposition;
  filename?: string;
  inline?: boolean;
}

export interface SignedUrlOptions {
  ttlSec?: number;
  disposition?: Disposition;
  filename?: string;
  requesterId?: number;
  apiKeyId?: number;
}

/**
 * Sanitize filename to prevent header injection and path traversal
 */
function sanitizeFilename(filename: string): string {
  // Remove path separators and control characters
  let sanitized = filename.replace(/[\/\\:*?"<>|]/g, '_');
  // Remove control characters
  sanitized = sanitized.replace(/[\x00-\x1f\x7f]/g, '');
  // Limit length
  if (sanitized.length > 255) {
    const ext = sanitized.split('.').pop();
    sanitized = sanitized.substring(0, 250 - (ext?.length || 0)) + (ext ? '.' + ext : '');
  }
  return sanitized || 'document';
}

/**
 * Format Content-Disposition header with RFC 5987 encoding for UTF-8 filenames
 */
function formatContentDisposition(disposition: Disposition, filename?: string): string {
  if (!filename) {
    return disposition;
  }

  const sanitized = sanitizeFilename(filename);
  const encoded = encodeURIComponent(sanitized);
  
  // Use RFC 5987 format for UTF-8 filenames
  return `${disposition}; filename="${sanitized}"; filename*=UTF-8''${encoded}`;
}

/**
 * Get document from database with authorization check
 */
export async function getDocument(
  type: DocumentType,
  id: number,
  userId?: number,
  isAdmin: boolean = false
): Promise<Document | null> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  let query: string;
  let params: any[];

  if (type === 'application_document') {
    query = `
      SELECT 
        ad.id,
        ad.file_path,
        ad.file_content,
        ad.mime_type,
        ad.doc_key,
        ad.size_bytes,
        ad.application_id
      FROM application_documents ad
      WHERE ad.id = @0
    `;
    params = [id];

    const rows = await AppDataSource.query(query, params);
    if (!rows.length) return null;

    const doc = rows[0];

    // Authorization check (unless admin)
    if (!isAdmin && userId) {
      // Check if user owns this application
      const appCheck = await AppDataSource.query(
        'SELECT TOP 1 user_id FROM applications WHERE id = @0',
        [doc.application_id]
      );

      if (appCheck.length && Number(appCheck[0].user_id) !== Number(userId)) {
        // Check if it's an agent application
        const agentAppCheck = await AppDataSource.query(
          `SELECT TOP 1 a.id 
           FROM agent_applications a 
           INNER JOIN agent_clients ac ON ac.id = a.client_id
           WHERE a.id = @0 AND ac.user_id = @1`,
          [doc.application_id, userId]
        );

        if (!agentAppCheck.length) {
          return null; // Not authorized
        }
      }
    }

    return {
      id: doc.id,
      filePath: doc.file_path,
      fileContent: doc.file_content,
      mimeType: doc.mime_type,
      sizeBytes: doc.size_bytes,
      applicationId: doc.application_id,
    };
  } else if (type === 'agent_application_document') {
    query = `
      SELECT 
        ad.id,
        ad.file_path,
        ad.file_content,
        ad.mime_type,
        ad.doc_key,
        ad.size_bytes,
        ad.application_id
      FROM agent_application_documents ad
      WHERE ad.id = @0
    `;
    params = [id];

    const rows = await AppDataSource.query(query, params);
    if (!rows.length) return null;

    const doc = rows[0];

    // Authorization check (unless admin)
    if (!isAdmin && userId) {
      // Check if user is the agent who owns this application
      const agentAppCheck = await AppDataSource.query(
        'SELECT TOP 1 agent_id FROM agent_applications WHERE id = @0',
        [doc.application_id]
      );

      if (agentAppCheck.length && Number(agentAppCheck[0].agent_id) !== Number(userId)) {
        return null; // Not authorized
      }
    }

    return {
      id: doc.id,
      filePath: doc.file_path,
      fileContent: doc.file_content,
      mimeType: doc.mime_type,
      sizeBytes: doc.size_bytes,
      applicationId: doc.application_id,
    };
  } else if (type === 'kyc_document') {
    query = `
      SELECT 
        id,
        file_path,
        file_content,
        mime_type,
        size_bytes,
        user_id
      FROM kyc_documents
      WHERE id = @0
    `;
    params = [id];

    const rows = await AppDataSource.query(query, params);
    if (!rows.length) return null;

    const doc = rows[0];

    // Authorization check (unless admin)
    if (!isAdmin && userId && Number(doc.user_id) !== Number(userId)) {
      return null; // Not authorized
    }

    return {
      id: doc.id,
      filePath: doc.file_path,
      fileContent: doc.file_content,
      mimeType: doc.mime_type,
      sizeBytes: doc.size_bytes,
    };
  }

  return null;
}

/**
 * Stream document to response with proper headers
 */
export async function streamDocument(
  document: Document,
  res: Response,
  options: StreamOptions = { disposition: 'inline' }
): Promise<void> {
  const { disposition, filename } = options;

  // Set headers
  res.setHeader('Content-Type', document.mimeType || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Download-Options', 'noopen');
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  // Set Content-Disposition with filename
  const finalFilename = filename || document.originalFilename;
  res.setHeader('Content-Disposition', formatContentDisposition(disposition, finalFilename));

  // Stream from blob if available
  if (document.fileContent) {
    const buffer = Buffer.from(document.fileContent);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
    return;
  }

  // Stream from file path
  if (document.filePath) {
    // Check if S3 reference
    if (document.filePath.startsWith('{')) {
      // TODO: Implement S3 streaming or presigned URL
      res.status(501).json({ 
        error: 's3_streaming_not_implemented',
        message: 'S3 document streaming is not yet implemented'
      });
      return;
    }

    // Stream from local file
    const localPath = decryptPath(document.filePath);
    
    // Check if file exists
    if (!fs.existsSync(localPath)) {
      res.status(404).json({ 
        error: 'file_not_found',
        message: 'Document file not found on disk'
      });
      return;
    }

    // Get file stats for Content-Length
    const stats = fs.statSync(localPath);
    res.setHeader('Content-Length', stats.size.toString());

    // Stream file
    const stream = fs.createReadStream(localPath);
    stream.on('error', (error) => {
      console.error('[DocumentDownloadService] Stream error:', error);
      if (!res.headersSent) {
        res.status(500).json({ 
          error: 'stream_error',
          message: 'Failed to stream document'
        });
      }
    });
    stream.pipe(res);
    return;
  }

  // No content available
  res.status(404).json({ 
    error: 'no_content',
    message: 'Document has no content available'
  });
}

/**
 * Generate signed download URL
 */
export function generateSignedUrl(
  type: DocumentType,
  id: number,
  options: SignedUrlOptions = {}
): { url: string; expiresAt: Date } {
  const {
    ttlSec = 600, // 10 minutes default
    disposition = 'inline',
    filename,
    requesterId,
    apiKeyId,
  } = options;

  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  
  // Build payload - map document type to kind
  let kind: string;
  if (type === 'application_document') {
    kind = 'appdoc';
  } else if (type === 'agent_application_document') {
    kind = 'agentdoc';
  } else {
    kind = 'kycdoc';
  }
  let payload = `kind=${kind}&id=${id}&exp=${exp}`;
  
  if (disposition) {
    payload += `&disp=${disposition}`;
  }
  
  if (filename) {
    const sanitized = sanitizeFilename(filename);
    payload += `&fn=${encodeURIComponent(sanitized)}`;
  }

  if (requesterId) {
    payload += `&req=${requesterId}`;
  }

  if (apiKeyId) {
    payload += `&ak=${apiKeyId}`;
  }

  // Generate HMAC signature
  const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  
  const token = `${payload}&sig=${sig}`;
  const url = `/downloads/${token}`;
  const expiresAt = new Date(exp * 1000);

  return { url, expiresAt };
}

/**
 * Verify signed download URL token
 */
export function verifySignedUrl(token: string): {
  valid: boolean;
  kind?: 'appdoc' | 'kycdoc' | 'agentdoc';
  id?: number;
  exp?: number;
  disposition?: Disposition;
  filename?: string;
  requesterId?: number;
  apiKeyId?: number;
  error?: string;
} {
  try {
    const parts = new URLSearchParams(token.replace(/&/g, '&'));
    const kind = parts.get('kind') as 'appdoc' | 'kycdoc' | 'agentdoc' | null;
    const id = Number(parts.get('id'));
    const exp = Number(parts.get('exp'));
    const sig = parts.get('sig') || '';
    const disposition = (parts.get('disp') || 'inline') as Disposition;
    const filename = parts.get('fn') || undefined;
    const requesterId = parts.get('req') ? Number(parts.get('req')) : undefined;
    const apiKeyId = parts.get('ak') ? Number(parts.get('ak')) : undefined;

    // Validate required fields
    if (!kind || !id || !exp || !sig) {
      return { valid: false, error: 'invalid_token' };
    }

    // Check expiration
    if (Date.now() > exp * 1000) {
      return { valid: false, error: 'token_expired' };
    }

    // Verify signature
    let payload = `kind=${kind}&id=${id}&exp=${exp}`;
    if (parts.get('disp')) payload += `&disp=${disposition}`;
    if (parts.get('fn')) payload += `&fn=${encodeURIComponent(filename!)}`;
    if (parts.get('req')) payload += `&req=${requesterId}`;
    if (parts.get('ak')) payload += `&ak=${apiKeyId}`;

    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');

    if (sig !== expected) {
      return { valid: false, error: 'invalid_signature' };
    }

    const result: any = {
      valid: true,
      kind,
      id,
      exp,
      disposition,
    };
    if (filename !== undefined && filename !== null) {
      result.filename = decodeURIComponent(filename);
    }
    if (requesterId !== undefined) result.requesterId = requesterId;
    if (apiKeyId !== undefined) result.apiKeyId = apiKeyId;
    return result;
  } catch (error) {
    return { valid: false, error: 'parse_error' };
  }
}

/**
 * Get original filename from database for a document
 */
export async function getDocumentFilename(type: DocumentType, id: number): Promise<string | null> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  let query: string;
  if (type === 'application_document') {
    query = 'SELECT TOP 1 doc_key FROM application_documents WHERE id = @0';
  } else if (type === 'agent_application_document') {
    query = 'SELECT TOP 1 doc_key FROM agent_application_documents WHERE id = @0';
  } else {
    query = 'SELECT TOP 1 doc_key FROM kyc_documents WHERE id = @0';
  }

  const rows = await AppDataSource.query(query, [id]);
  if (!rows.length) return null;

  // Use doc_key as filename
  if (rows[0].doc_key) {
    // doc_key might already have an extension, if not add a generic one
    const docKey = rows[0].doc_key;
    if (docKey.includes('.')) {
      return docKey;
    }
    return `${docKey}.pdf`;
  }

  return null;
}

