import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { validateUploadSecurity } from '../utils/fileFormatValidator';
import { logger } from '../utils/logger';

export interface SecureUploadRequest extends Request {
  secureFilename?: string;
  fileMetadata?: {
    originalName: string;
    size: number;
    mimetype: string;
  };
}

/**
 * Validate uploaded file for security
 * - Blocks dangerous file types
 * - Checks file size limits
 * - Validates magic bytes
 * - Generates secure UUID-based filename
 */
export const validateUpload = async (
  req: SecureUploadRequest,
  res: Response,
  next: NextFunction
) => {
  const file = req.file;

  if (!file) {
    return res.status(400).json({ 
      error: 'no_file_provided',
      message: 'No file was uploaded'
    });
  }

  // Validate file security
  const validation = validateUploadSecurity(
    file.originalname,
    file.buffer,
    file.mimetype
  );

  if (!validation.isValid) {
    logger.warn('File upload rejected', {
      filename: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
      error: validation.error,
      userId: req.user?.id,
      ip: req.ip,
    });

    return res.status(400).json({
      error: validation.error,
      message: validation.suggestion || 'File validation failed',
    });
  }

  // Generate secure server-side filename (UUID + extension)
  const extension = file.originalname.toLowerCase().match(/\.[^.]+$/)?.[0] || '';
  req.secureFilename = `${uuidv4()}${extension}`;
  
  req.fileMetadata = {
    originalName: file.originalname,
    size: file.size,
    mimetype: file.mimetype,
  };

  logger.info('File upload validated', {
    originalName: file.originalname,
    secureFilename: req.secureFilename,
    size: file.size,
    userId: req.user?.id,
  });

  next();
};
