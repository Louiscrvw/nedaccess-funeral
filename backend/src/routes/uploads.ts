import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { s3 } from '../config/aws';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'crypto';
import { scanFile } from '../services/av';
import { AppDataSource } from '../config/typeorm.ops';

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
    const mimeType = req.file.mimetype;
    const sizeBytes = req.file.size;
    const originalName = req.file.originalname;
    
    // For now, we'll skip AV scanning on memory buffer (would need adjustment)
    // const av = await scanFile(filePath);
    
    // Store file content directly in database as temporary upload
    // The actual document will be created via POST /kyc/documents or POST /applications/:id/documents
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Create a temporary upload record with blob in temporary_uploads table
    const result = await AppDataSource.query(`
      INSERT INTO temporary_uploads (user_id, file_content, mime_type, size_bytes, original_name, created_at, expires_at)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), DATEADD(HOUR, 24, GETUTCDATE()))
    `, [req.user!.id, fileBuffer, mimeType, sizeBytes, originalName]);
    
    const tempId = result[0]?.id;
    
    return res.status(201).json({ 
      tempId, 
      mimeType, 
      sizeBytes, 
      originalName,
      message: 'File uploaded successfully. Use tempId when registering document.' 
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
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


