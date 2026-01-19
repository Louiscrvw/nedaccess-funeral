import { Router } from 'express';
import { verifySignedUrl, getDocument, streamDocument } from '../services/documentDownloadService';
import { logDocumentAccess, logDocumentAccessFailure } from '../services/documentAuditLog';
import type { DocumentType } from '../services/documentAuditLog';

const router = Router();

/**
 * GET /downloads/:token
 * 
 * Secure signed URL download endpoint with:
 * - Token verification and expiration
 * - Audit logging
 * - Security headers
 * - Proper error handling
 * - Support for filename and disposition parameters
 * 
 * Token format: kind=appdoc|kycdoc&id=<id>&exp=<unix>&disp=inline|attachment&fn=<filename>&req=<userId>&ak=<apiKeyId>&sig=<hmac>
 */
router.get('/:token', async (req, res) => {
  const encodedToken = String(req.params.token || '');
  let token: string;
  try {
    // Decode base64url token
    token = Buffer.from(encodedToken, 'base64url').toString('utf-8');
  } catch (err) {
    return res.status(400).json({
      error: 'invalid_token_encoding',
      message: 'Token must be base64url encoded',
    });
  }

  let documentType: DocumentType | undefined;
  let documentId: number | undefined;

  try {
    // Verify signed URL token
    const verification = verifySignedUrl(token);
    
    if (!verification.valid) {
      const errorCode = verification.error || 'invalid_token';
      const statusCode = errorCode === 'token_expired' ? 410 : 400;
      
      // Log failed access attempt (best effort)
      if (verification.id && verification.kind) {
        documentType = verification.kind === 'appdoc' ? 'application_document' : 'kyc_document';
        await logDocumentAccessFailure(
          req,
          documentType,
          verification.id,
          'signed_url',
          errorCode === 'token_expired' ? 'expired' : 'error',
          `Token verification failed: ${errorCode}`
        ).catch(console.error);
      }
      
      return res.status(statusCode).json({
        error: errorCode,
        message: errorCode === 'token_expired' ? 'Download link has expired' : 'Invalid download link',
      });
    }

    // Extract verified parameters
    documentType = verification.kind === 'appdoc' ? 'application_document' : 'kyc_document';
    documentId = verification.id!;
    const disposition = verification.disposition || 'inline';
    const filename = verification.filename;

    // Get document (no authorization check for signed URLs - they're pre-authorized)
    const document = await getDocument(documentType, documentId, undefined, true);
    
    if (!document) {
      await logDocumentAccessFailure(
        req,
        documentType,
        documentId,
        'signed_url',
        'not_found',
        'Document not found'
      ).catch(console.error);

      return res.status(404).json({
        error: 'document_not_found',
        message: 'The requested document was not found',
      });
    }

    // Log successful access
    const logData: any = {
      documentType,
      documentId,
      accessMethod: 'signed_url',
      status: 'success',
      disposition,
    };
    if (verification.requesterId !== undefined && verification.requesterId !== null) {
      logData.userId = verification.requesterId;
    }
    if (verification.apiKeyId !== undefined && verification.apiKeyId !== null) {
      logData.apiKeyId = verification.apiKeyId;
    }
    const ipAddr = req.ip || req.socket?.remoteAddress;
    if (ipAddr) logData.ipAddress = ipAddr;
    const ua = req.headers['user-agent'];
    if (ua) logData.userAgent = ua;
    await logDocumentAccess(logData).catch(console.error);

    // Stream document with proper headers
    const streamOpts: any = { disposition };
    if (filename) streamOpts.filename = filename;
    await streamDocument(document, res, streamOpts);

  } catch (error: any) {
    console.error('[Downloads] Error serving document:', error);
    
    // Log error (best effort)
    if (documentType && documentId) {
      await logDocumentAccessFailure(
        req,
        documentType,
        documentId,
        'signed_url',
        'error',
        error.message
      ).catch(console.error);
    }

    if (!res.headersSent) {
      return res.status(500).json({
        error: 'download_failed',
        message: 'Failed to download document',
      });
    }
  }
});

export default router;




