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
    const { lookupApplication } = await import('../queries/applications');
    const result = await lookupApplication(applicationId);
    
    if (!result) {
      return null;
    }
    
    const { applications: QApps } = await import('../queries');
    const tableName = result.isAgentApplication ? 'agent_applications' : 'applications';
    const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';
    
    const apps = await QApps.getApplicationForSftpExport(Number(applicationId), tableName);

    if (apps.length === 0) {
      return null;
    }

    const app = apps[0];

    // Fetch answers from correct table
    const answers = await QApps.getApplicationAnswersForExport(Number(applicationId), answersTable);

    const answersMap: Record<string, any> = {};
    for (const ans of answers) {
      try {
        answersMap[ans.field_key] = JSON.parse(ans.value_json);
      } catch {
        answersMap[ans.field_key] = ans.value_json;
      }
    }

    // Fetch documents
    const documents = await QApps.getApplicationDocumentsForExport(Number(applicationId));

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
    const { sftpExports: QSftpExports } = await import('../queries');
    const result = await QSftpExports.insertSftpExport(
      Number(applicationId),
      productKey,
      'PENDING',
      csvFilename,
      zipFilename,
      maxAttempts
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
    const { sftpExports: QSftpExports } = await import('../queries');
    await QSftpExports.updateSftpExportStatus(exportId, status, errorMessage);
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
    const { sftpExports: QSftpExports } = await import('../queries');
    await QSftpExports.updateSftpExportWithPaths(
      exportId,
      'SUCCESS',
      remoteCsvPath,
      remoteZipPath,
      fileSize
    );
  }

  /**
   * Handle export failure
   */
  async handleExportFailure(exportId: string, error: any): Promise<void> {
    const { sftpExports: QSftpExports } = await import('../queries');
    const errorMessage = error.message || String(error);

    // Get current export record
    const exports = await QSftpExports.getSftpExportRetryInfo(exportId);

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
      
      await QSftpExports.updateSftpExportRetryAttempt(
        exportId,
        'RETRYING',
        attemptCount,
        errorMessage,
        nextRetryAt
      );

      logger.info(`Scheduled export retry`, {
        exportId,
        attemptCount,
        maxAttempts,
        nextRetryAt
      });
    } else {
      // Max attempts reached, mark as failed
      await QSftpExports.updateSftpExportRetryAttempt(
        exportId,
        'FAILED',
        attemptCount,
        errorMessage,
        null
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
    const { sftpExports: QSftpExports } = await import('../queries');
    // Mark notification as sent (email sending will be handled by worker)
    await QSftpExports.markSftpExportNotificationSent(exportId);
  }

  /**
   * Get export status
   */
  async getExportStatus(exportId: string): Promise<any> {
    const { sftpExports: QSftpExports } = await import('../queries');
    const exports = await QSftpExports.getSftpExportStatus(exportId);
    return exports[0] || null;
  }

  /**
   * Retry export manually
   */
  async retryExport(exportId: string): Promise<void> {
    const { sftpExports: QSftpExports } = await import('../queries');
    const exports = await QSftpExports.getApplicationIdFromSftpExport(exportId);

    if (exports.length === 0) {
      throw new Error(`Export ${exportId} not found`);
    }

    const applicationId = exports[0].application_id;
    
    // Reset export record
    await QSftpExports.resetSftpExportForRetry(exportId, 'PENDING');

    // Trigger export
    await this.exportApplicationToSftp(applicationId);
  }
}

