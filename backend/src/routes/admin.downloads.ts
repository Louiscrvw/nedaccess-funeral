import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { AppDataSource } from '../config/typeorm.ops';
import { ApplicationDownloadService } from '../services/applicationDownloadService';
import { z } from 'zod';
import { createReadStream, promises as fs } from 'fs';

const router = Router();
const downloadService = new ApplicationDownloadService();

/**
 * Download application package (CSV + documents ZIP)
 * GET /admin/applications/:id/download/package
 */
router.get('/applications/:id/download/package', requireAuth, requirePermission('applications.export'), async (req, res) => {
  const applicationId = String(req.params.id);
  let cleanup: (() => Promise<void>) | null = null;

  try {
    // Validate applicationId
    const validation = z.coerce.number().int().positive().safeParse(applicationId);
    if (!validation.success) {
      return res.status(400).json({ 
        error: 'invalid_application_id', 
        message: 'Application ID must be a positive integer' 
      });
    }

    // Verify application exists and is SUBMITTED
    const { lookupApplication } = await import('../queries/applications');
    const result = await lookupApplication(applicationId, 'id, status');
    
    if (!result) {
      return res.status(404).json({ 
        error: 'application_not_found', 
        message: 'Application not found' 
      });
    }

    const application = result.app;
    
    // Initialize database
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    if (application.status !== 'SUBMITTED') {
      return res.status(400).json({ 
        error: 'application_not_submitted', 
        message: 'Application must be SUBMITTED to download package. Current status: ' + application.status 
      });
    }

    // Generate download package
    const { zipPath, filename, cleanup: cleanupFn } = await downloadService.generateDownloadPackage(applicationId);
    cleanup = cleanupFn;

    // Get file stats for Content-Length
    const stats = await fs.stat(zipPath);
    const fileSize = stats.size;

    // Set response headers for download
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', fileSize);

    // Stream the file
    const fileStream = createReadStream(zipPath);

    fileStream.on('error', async (streamError) => {
      console.error('[Admin Downloads] Stream error:', streamError);
      if (cleanup) {
        await cleanup();
      }
      if (!res.headersSent) {
        return res.status(500).json({ 
          error: 'stream_failed', 
          message: 'Failed to stream download package' 
        });
      }
    });

    fileStream.on('end', async () => {
      if (cleanup) {
        await cleanup();
      }
    });

    // Pipe to response
    fileStream.pipe(res);

  } catch (error: any) {
    console.error('[Admin Downloads] Package generation failed:', error);
    
    // Cleanup if not already done
    if (cleanup) {
      try {
        await cleanup();
      } catch {
        // Ignore cleanup errors
      }
    }

    // Send error response if headers not sent
    if (!res.headersSent) {
      return res.status(500).json({ 
        error: 'generation_failed', 
        message: error.message || 'Failed to generate download package' 
      });
    }
  }
});

export default router;

