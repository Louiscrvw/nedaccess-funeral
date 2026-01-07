import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { validateUpload } from '../middleware/uploadValidation';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { s3 } from '../config/aws';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'crypto';
import { scanFile } from '../services/av';
import { AppDataSource } from '../config/typeorm.ops';
import { validateFileType } from '../utils/fileValidation';
import { sanitizeFilename, validateFilename } from '../utils/filenameSanitizer';
import { scanFileContent } from '../utils/contentScanner';
import { audit } from '../services/audit';

const router = Router();

// Temporary storage for multer (files will be deleted after storing in DB)
const storageRoot = env.STORAGE_ROOT;
const uploadDir = path.join(storageRoot, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({ 
  dest: uploadDir, 
  limits: { fileSize: env.FILE_MAX_MB * 1024 * 1024 },
  storage: multer.memoryStorage() // Store in memory for direct DB insert
});

// POST /uploads — multipart file upload (stored as blob in database)
// Allow authenticated users 40 requests per minute for multi-document uploads
const uploadsLimiter = rateLimit({ windowMs: 60_000, max: 40 });
router.post('/uploads', requireAuth, uploadsLimiter, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file_required' });
    
    const fileBuffer = req.file.buffer;
    const claimedMimeType = req.file.mimetype;
    const sizeBytes = req.file.size;
    const originalName = req.file.originalname;
    
    console.log('[UPLOAD_SECURITY] Starting validation:', {
      originalName,
      claimedMimeType,
      sizeBytes,
      userId: req.user!.id,
    });

    // 1. Validate filename for dangerous patterns
    const filenameValidation = validateFilename(originalName);
    if (!filenameValidation.isValid) {
      console.warn('[UPLOAD_SECURITY] Filename validation failed:', {
        originalName,
        errors: filenameValidation.errors,
        userId: req.user!.id,
      });
      
      await audit({
        actorId: req.user!.id,
        action: 'upload.filename_validation_failed',
        resourceType: 'upload',
        resourceId: '',
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { originalName, errors: filenameValidation.errors },
      });
      
      return res.status(400).json({
        error: 'invalid_filename',
        message: 'Filename contains invalid or dangerous characters',
        details: filenameValidation.errors,
      });
    }

    // 2. Sanitize filename for safe storage
    const sanitizedName = sanitizeFilename(originalName);
    console.log('[UPLOAD_SECURITY] Filename sanitized:', { originalName, sanitizedName });

    // 3. Validate file type using magic bytes (strict validation)
    const fileTypeValidation = await validateFileType(
      fileBuffer,
      claimedMimeType,
      originalName
    );

    if (!fileTypeValidation.isValid) {
      console.warn('[UPLOAD_SECURITY] File type validation failed:', {
        originalName: sanitizedName,
        claimedMime: claimedMimeType,
        detectedMime: fileTypeValidation.detectedMime,
        errors: fileTypeValidation.errors,
        userId: req.user!.id,
      });
      
      await audit({
        actorId: req.user!.id,
        action: 'upload.filetype_validation_failed',
        resourceType: 'upload',
        resourceId: '',
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: {
          originalName: sanitizedName,
          claimedMime: claimedMimeType,
          detectedMime: fileTypeValidation.detectedMime,
          errors: fileTypeValidation.errors,
        },
      });
      
      return res.status(400).json({
        error: 'invalid_file_type',
        message: 'File type validation failed',
        details: fileTypeValidation.errors,
      });
    }

    // Log warnings if any
    if (fileTypeValidation.warnings.length > 0) {
      console.warn('[UPLOAD_SECURITY] File type warnings:', {
        originalName: sanitizedName,
        warnings: fileTypeValidation.warnings,
      });
    }

    // 4. Scan file content for dangerous patterns
    const contentScan = scanFileContent(fileBuffer, fileTypeValidation.detectedMime!);

    if (contentScan.isDangerous) {
      console.warn('[UPLOAD_SECURITY] Dangerous content detected:', {
        originalName: sanitizedName,
        threats: contentScan.threats,
        userId: req.user!.id,
      });
      
      await audit({
        actorId: req.user!.id,
        action: 'upload.dangerous_content_detected',
        resourceType: 'upload',
        resourceId: '',
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: {
          originalName: sanitizedName,
          threats: contentScan.threats,
          warnings: contentScan.warnings,
        },
      });
      
      return res.status(400).json({
        error: 'dangerous_content',
        message: 'File contains potentially dangerous content',
        details: contentScan.threats,
      });
    }

    // Log content warnings if any
    if (contentScan.warnings.length > 0) {
      console.warn('[UPLOAD_SECURITY] Content scan warnings:', {
        originalName: sanitizedName,
        warnings: contentScan.warnings,
      });
    }

    // 5. Future: AV scanning (currently stubbed)
    // const av = await scanFile(filePath);
    // if (av === 'INFECTED') { return res.status(400).json({ error: 'virus_detected' }); }

    console.log('[UPLOAD_SECURITY] All validations passed:', {
      originalName: sanitizedName,
      detectedMime: fileTypeValidation.detectedMime,
      sizeBytes,
    });

    // 6. Store file content directly in database as temporary upload
    // The actual document will be created via POST /kyc/documents or POST /applications/:id/documents
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Use detected MIME type (trusted) instead of claimed MIME type
    const trustedMimeType = fileTypeValidation.detectedMime!;
    
    const result = await AppDataSource.query(`
      INSERT INTO temporary_uploads (user_id, file_content, mime_type, size_bytes, original_name, created_at, expires_at)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), DATEADD(HOUR, 24, GETUTCDATE()))
    `, [req.user!.id, fileBuffer, trustedMimeType, sizeBytes, sanitizedName]);
    
    const tempId = result[0]?.id;
    
    await audit({
      actorId: req.user!.id,
      action: 'upload.success',
      resourceType: 'upload',
      resourceId: String(tempId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {
        originalName,
        sanitizedName,
        mimeType: trustedMimeType,
        sizeBytes,
        tempId,
      },
    });
    
    return res.status(201).json({ 
      tempId, 
      mimeType: trustedMimeType, 
      sizeBytes, 
      originalName: sanitizedName,
      message: 'File uploaded successfully. Use tempId when registering document.' 
    });
  } catch (err) {
    console.error('[UPLOAD_SECURITY] Upload failed:', err);
    return res.status(500).json({ error: 'upload_failed' });
  }
});

export default router;

// S3 presign (simple server-side put via signed URL could be added; here we accept Path + upload via server as a placeholder)
router.post('/uploads/presign', requireAuth, async (req, res) => {
  if (!env.AWS_TEXTRACT_S3_BUCKET) return res.status(400).json({ error: 'bucket_not_configured' });
  const key = `uploads/${req.user!.id}/${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  // For simplicity return bucket/key; in real presign flow, generate pre-signed URL client can PUT to
  return res.json({ bucket: env.AWS_TEXTRACT_S3_BUCKET, key });
});


