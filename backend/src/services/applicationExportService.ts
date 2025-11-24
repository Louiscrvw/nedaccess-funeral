import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import { SftpService } from './sftpService';
import { createObjectCsvStringifier } from 'csv-writer';
import archiver from 'archiver';
import { createWriteStream, promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomBytes } from 'crypto';

interface ApplicationData {
  application_id: string;
  user_id: string;
  user_email: string;
  product_key: string;
  product_name: string;
  status: string;
  submitted_at: string | null;
  created_at: string;
  kyc_status: string | null;
  kyc_passed_at: string | null;
  answers: Record<string, any>;
  documents: Array<{
    doc_key: string;
    file_path: string | null;
    mime_type: string;
    size_bytes: number;
  }>;
}

export class ApplicationExportService {
  private sftpService: SftpService;

  constructor() {
    this.sftpService = new SftpService();
  }

  /**
   * Main entry point: Export application to SFTP
   */
  async exportApplicationToSftp(applicationId: string): Promise<void> {
    const tmpDir = join(tmpdir(), `sftp-export-${randomBytes(8).toString('hex')}`);
    let exportId: string | null = null;

    try {
      // Create temporary directory
      await fs.mkdir(tmpDir, { recursive: true });
      logger.info(`Created temporary directory for export: ${tmpDir}`, { applicationId });

      // Fetch application data
      const appData = await this.fetchApplicationData(applicationId);
      if (!appData) {
        throw new Error(`Application ${applicationId} not found`);
      }

      // Generate filenames
      const csvFilename = `application_${applicationId}.csv`;
      const zipFilename = `application_${applicationId}_documents.zip`;
      const csvPath = join(tmpDir, csvFilename);
      const zipPath = join(tmpDir, zipFilename);

      // Get SFTP config
      const sftpConfig = await this.sftpService.getConfig(appData.product_key);

      // Create export record
      exportId = await this.createExportRecord(
        applicationId,
        appData.product_key,
        csvFilename,
        zipFilename,
        sftpConfig.maxRetryAttempts || 6
      );

      // Update status to UPLOADING
      await this.updateExportStatus(exportId, 'UPLOADING', null);

      // Generate CSV
      await this.generateApplicationCsv(appData, csvPath);
      logger.info(`Generated CSV: ${csvPath}`, { applicationId, exportId });

      // Bundle documents into ZIP
      const zipSize = await this.bundleDocuments(appData, zipPath);
      logger.info(`Generated ZIP: ${zipPath}`, { applicationId, exportId, zipSize });

      // Upload to SFTP
      const remoteCsvPath = await this.uploadToSftp(csvPath, appData.product_key, csvFilename);
      const remoteZipPath = await this.uploadToSftp(zipPath, appData.product_key, zipFilename);

      // Update export record as success
      await this.markExportSuccess(exportId, remoteCsvPath, remoteZipPath, zipSize);
      logger.info(`Successfully exported application to SFTP`, {
        applicationId,
        exportId,
        remoteCsvPath,
        remoteZipPath
      });
    } catch (error: any) {
      logger.error('Failed to export application to SFTP', { error, applicationId, exportId });
      if (exportId) {
        await this.handleExportFailure(exportId, error);
      }
      throw error;
    } finally {
      // Cleanup temporary files
      try {
        await fs.rm(tmpDir, { recursive: true, force: true });
        logger.debug(`Cleaned up temporary directory: ${tmpDir}`);
      } catch (cleanupError) {
        logger.warn('Failed to cleanup temporary directory', { error: cleanupError, tmpDir });
      }
    }
  }

  /**
   * Fetch application data with all related information
   */
  private async fetchApplicationData(applicationId: string): Promise<ApplicationData | null> {
    // Determine which table to query
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(applicationId);
    
    if (!result) {
      return null;
    }
    
    const tableName = result.isAgentApplication ? 'agent_applications' : 'applications';
    const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';
    
    const apps = await AppDataSource.query(
      `SELECT 
        a.id as application_id,
        a.user_id,
        u.email as user_email,
        a.product_key,
        p.name as product_name,
        a.status,
        a.submitted_at,
        a.created_at,
        k.status as kyc_status,
        k.passed_at as kyc_passed_at
       FROM ${tableName} a
       INNER JOIN users u ON a.user_id = u.id
       LEFT JOIN products p ON a.product_key = p.key_slug
       LEFT JOIN kyc_sessions k ON a.kyc_session_id = k.id
       WHERE a.id = @0`,
      [applicationId]
    );

    if (apps.length === 0) {
      return null;
    }

    const app = apps[0];

    // Fetch answers from correct table
    const answers = await AppDataSource.query(
      `SELECT field_key, field_value as value_json FROM ${answersTable} WHERE application_id = @0`,
      [applicationId]
    );

    const answersMap: Record<string, any> = {};
    for (const ans of answers) {
      try {
        answersMap[ans.field_key] = JSON.parse(ans.value_json);
      } catch {
        answersMap[ans.field_key] = ans.value_json;
      }
    }

    // Fetch documents
    const documents = await AppDataSource.query(
      `SELECT doc_key, file_path, mime_type, size_bytes FROM application_documents WHERE application_id = @0`,
      [applicationId]
    );

    return {
      ...app,
      answers: answersMap,
      documents: documents || []
    };
  }

  /**
   * Generate CSV file with application data
   */
  private async generateApplicationCsv(appData: ApplicationData, csvPath: string): Promise<void> {
    // Flatten nested answers for CSV
    const flatAnswers: Record<string, any> = {};
    for (const [key, value] of Object.entries(appData.answers)) {
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        // Flatten nested objects
        for (const [nestedKey, nestedValue] of Object.entries(value)) {
          flatAnswers[`${key}_${nestedKey}`] = nestedValue;
        }
      } else if (Array.isArray(value)) {
        flatAnswers[key] = JSON.stringify(value);
      } else {
        flatAnswers[key] = value;
      }
    }

    // Build CSV row
    const row: Record<string, any> = {
      application_id: appData.application_id,
      user_id: appData.user_id,
      user_email: appData.user_email,
      product_key: appData.product_key,
      product_name: appData.product_name,
      status: appData.status,
      submitted_at: appData.submitted_at || '',
      created_at: appData.created_at,
      kyc_status: appData.kyc_status || '',
      kyc_passed_at: appData.kyc_passed_at || '',
      document_list: appData.documents.map(d => d.file_path || d.doc_key).join('|'),
      ...flatAnswers
    };

    // Create CSV with UTF-8 BOM for proper encoding in Excel
    const csvStringifier = createObjectCsvStringifier({
      header: Object.keys(row).map(key => ({ id: key, title: key }))
    });

    const BOM = '\ufeff';
    const csvContent = BOM + csvStringifier.getHeaderString() + csvStringifier.stringifyRecords([row]);
    await fs.writeFile(csvPath, csvContent, 'utf8');
  }

  /**
   * Bundle application documents into a ZIP file
   */
  private async bundleDocuments(appData: ApplicationData, zipPath: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const output = createWriteStream(zipPath);
      const archive = archiver('zip', { zlib: { level: 9 } });

      let totalSize = 0;

      output.on('close', () => {
        totalSize = archive.pointer();
        resolve(totalSize);
      });

      archive.on('error', (err) => {
        reject(err);
      });

      archive.pipe(output);

      // Add documents from S3/storage
      // For now, we'll add a placeholder text file if no documents
      if (appData.documents.length === 0) {
        archive.append('No documents attached to this application.', { name: 'README.txt' });
      } else {
        // TODO: Download from S3 and add to archive
        // For now, add document list
        const docList = appData.documents.map((d, idx) => 
          `${idx + 1}. ${d.file_path || d.doc_key} (${d.mime_type}) - Size: ${d.size_bytes} bytes`
        ).join('\n');
        archive.append(`Documents attached to this application:\n\n${docList}\n\nNote: Document files not included in this export yet.`, 
          { name: 'DOCUMENTS.txt' });
      }

      archive.finalize();
    });
  }

  /**
   * Upload file to SFTP server
   */
  private async uploadToSftp(
    localPath: string,
    productKey: string,
    filename: string
  ): Promise<string> {
    const config = await this.sftpService.getConfig(productKey);
    
    // Build remote path: /root_path/product_key/filename
    const productFolder = join(config.rootPath, productKey).replace(/\\/g, '/');
    const remotePath = join(productFolder, filename).replace(/\\/g, '/');

    try {
      await this.sftpService.connect(config);
      await this.sftpService.ensureDirectory(productFolder);
      await this.sftpService.uploadFile(localPath, remotePath);
      await this.sftpService.disconnect();
      
      return remotePath;
    } catch (error) {
      await this.sftpService.disconnect();
      throw error;
    }
  }

  /**
   * Create export record in database
   */
  private async createExportRecord(
    applicationId: string,
    productKey: string,
    csvFilename: string,
    zipFilename: string,
    maxAttempts: number
  ): Promise<string> {
    const result = await AppDataSource.query(
      `INSERT INTO sftp_exports 
       (application_id, product_key, status, csv_filename, zip_filename, max_attempts, attempt_count)
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, @4, @5, 0)`,
      [applicationId, productKey, 'PENDING', csvFilename, zipFilename, maxAttempts]
    );
    return String(result[0].id);
  }

  /**
   * Update export status
   */
  private async updateExportStatus(
    exportId: string,
    status: string,
    errorMessage: string | null
  ): Promise<void> {
    await AppDataSource.query(
      `UPDATE sftp_exports 
       SET status = @0, error_message = @1, last_attempt_at = GETUTCDATE(), updated_at = GETUTCDATE()
       WHERE id = @2`,
      [status, errorMessage, exportId]
    );
  }

  /**
   * Mark export as successful
   */
  private async markExportSuccess(
    exportId: string,
    remoteCsvPath: string,
    remoteZipPath: string,
    fileSize: number
  ): Promise<void> {
    await AppDataSource.query(
      `UPDATE sftp_exports 
       SET status = @0, 
           remote_csv_path = @1, 
           remote_zip_path = @2, 
           file_size_bytes = @3,
           exported_at = GETUTCDATE(),
           updated_at = GETUTCDATE()
       WHERE id = @4`,
      ['SUCCESS', remoteCsvPath, remoteZipPath, fileSize, exportId]
    );
  }

  /**
   * Handle export failure
   */
  async handleExportFailure(exportId: string, error: any): Promise<void> {
    const errorMessage = error.message || String(error);

    // Get current export record
    const exports = await AppDataSource.query(
      `SELECT attempt_count, max_attempts, retry_interval_minutes, sftp_config_id
       FROM sftp_exports e
       LEFT JOIN sftp_configurations c ON e.sftp_config_id = c.id
       WHERE e.id = @0`,
      [exportId]
    );

    if (exports.length === 0) {
      logger.error('Export record not found for failure handling', { exportId });
      return;
    }

    const exportRecord = exports[0];
    const attemptCount = exportRecord.attempt_count + 1;
    const maxAttempts = exportRecord.max_attempts;
    const retryIntervalMinutes = exportRecord.retry_interval_minutes || 10;

    if (attemptCount < maxAttempts) {
      // Schedule retry
      const nextRetryAt = new Date(Date.now() + retryIntervalMinutes * 60 * 1000);
      
      await AppDataSource.query(
        `UPDATE sftp_exports 
         SET status = @0, 
             attempt_count = @1, 
             error_message = @2,
             next_retry_at = @3,
             last_attempt_at = GETUTCDATE(),
             updated_at = GETUTCDATE()
         WHERE id = @4`,
        ['RETRYING', attemptCount, errorMessage, nextRetryAt, exportId]
      );

      logger.info(`Scheduled export retry`, {
        exportId,
        attemptCount,
        maxAttempts,
        nextRetryAt
      });
    } else {
      // Max attempts reached, mark as failed
      await AppDataSource.query(
        `UPDATE sftp_exports 
         SET status = @0, 
             attempt_count = @1, 
             error_message = @2,
             last_attempt_at = GETUTCDATE(),
             updated_at = GETUTCDATE()
         WHERE id = @3`,
        ['FAILED', attemptCount, errorMessage, exportId]
      );

      logger.error(`Export failed after max attempts`, {
        exportId,
        attemptCount,
        maxAttempts,
        errorMessage
      });

      // Send notification (will be handled by email service)
      await this.sendFailureNotification(exportId);
    }
  }

  /**
   * Send failure notification email
   */
  private async sendFailureNotification(exportId: string): Promise<void> {
    // Mark notification as sent (email sending will be handled by worker)
    await AppDataSource.query(
      `UPDATE sftp_exports SET notification_sent = 1 WHERE id = @0`,
      [exportId]
    );
  }

  /**
   * Get export status
   */
  async getExportStatus(exportId: string): Promise<any> {
    const exports = await AppDataSource.query(
      `SELECT * FROM sftp_exports WHERE id = @0`,
      [exportId]
    );
    return exports[0] || null;
  }

  /**
   * Retry export manually
   */
  async retryExport(exportId: string): Promise<void> {
    const exports = await AppDataSource.query(
      `SELECT application_id FROM sftp_exports WHERE id = @0`,
      [exportId]
    );

    if (exports.length === 0) {
      throw new Error(`Export ${exportId} not found`);
    }

    const applicationId = exports[0].application_id;
    
    // Reset export record
    await AppDataSource.query(
      `UPDATE sftp_exports 
       SET status = @0, 
           error_message = NULL,
           next_retry_at = NULL,
           updated_at = GETUTCDATE()
       WHERE id = @1`,
      ['PENDING', exportId]
    );

    // Trigger export
    await this.exportApplicationToSftp(applicationId);
  }
}

