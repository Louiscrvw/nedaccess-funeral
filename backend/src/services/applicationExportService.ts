import { logger } from '../utils/logger';
import { SftpService } from './sftpService';
import { sendSftpExportSuccessEmail } from './email';
import {
  FUNERAL_PRODUCTS,
  FUNERAL_TCS_FIXED_HEADERS,
  NEDBANK_TCS_HEADERS,
  buildFuneralTcsFixedRow,
  buildNedbankTcsRow,
} from './funeralTcsBatchTransformer';
import { createObjectCsvStringifier, createObjectCsvWriter } from 'csv-writer';
import archiver from 'archiver';
import { createWriteStream, promises as fs, statSync } from 'fs';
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
    const { getApplicationForWorkflow, getApplicationForSftpExport } = await import('../queries/applications');
    const result = await getApplicationForWorkflow(Number(applicationId));
    
    if (!result || result.length === 0) {
      return null;
    }
    
    const tableName = 'applications'; // Post-migration: unified table
    const { applications: QApps } = await import('../queries');
    const answersTable = 'application_answers'; // Unified table for all applications
    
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

    if (!applicationId) {
      throw new Error(
        `Export ${exportId} is a batch export and cannot be retried via this action. ` +
        `Use "Run Now" on the schedule to re-trigger the batch.`
      );
    }

    // Reset export record
    await QSftpExports.resetSftpExportForRetry(exportId, 'PENDING');

    // Trigger export
    await this.exportApplicationToSftp(applicationId);
  }

  // ==========================================================================
  // Scheduled batch export (CSV-only, many applications per file)
  // ==========================================================================

  /**
   * Run a scheduled batch export to SFTP.
   *
   * Selects matching applications according to the schedule's lookback mode
   * (INCREMENTAL / SNAPSHOT / WINDOW), generates a single CSV (one row per
   * application with denormalized user/product fields), uploads it to the
   * schedule's bound SFTP destination, and updates the schedule + sftp_exports
   * row.
   *
   * Always uploads even if zero rows match (header-only file) so downstream
   * consumers always see a file - keeps the contract predictable. Skip-empty
   * is intentionally a v2 add.
   */
  async exportBatchToSftp(scheduleId: string): Promise<{
    exportId: string;
    rowCount: number;
    remoteCsvPath: string;
    watermarkSubmittedAt: Date | null;
  }> {
    const {
      sftpExportSchedules: QSchedules,
      sftpExports: QSftpExports,
      applications: QApps,
    } = await import('../queries');
    const { getProductFieldKeys } = await import('../utils/formSchema');

    // 1. Load the schedule
    const scheduleRows = await QSchedules.getScheduleById(scheduleId);
    if (!scheduleRows || scheduleRows.length === 0) {
      throw new Error(`Schedule ${scheduleId} not found`);
    }
    const schedule = scheduleRows[0]!;

    // 2. Resolve the bound SFTP config (must use the schedule's specific
    //    config_id - never fall back to env, never resolve by product_key)
    const sftpConfig = await this.sftpService.getConfigById(schedule.sftp_config_id);

    // 3. Compute the application set
    const statusList = (schedule.status_filter || 'SUBMITTED')
      .split(',')
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0);

    let sinceSubmittedAt: Date | null = null;
    if (schedule.lookback_mode === 'INCREMENTAL') {
      sinceSubmittedAt = schedule.last_exported_submitted_at;
    } else if (schedule.lookback_mode === 'WINDOW') {
      const hours = schedule.lookback_hours ?? 24;
      sinceSubmittedAt = new Date(Date.now() - hours * 60 * 60 * 1000);
    }
    // SNAPSHOT: leave null (no time floor)

    // Determine format early so we can use it when building the query and path.
    const isFuneral = FUNERAL_PRODUCTS.has(schedule.product_key);
    const isNedbankTcs = isFuneral && schedule.export_format === 'NEDBANK_TCS';

    // When using the Nedbank TCS 23-column format, both funeral products are
    // merged into one file — query for both product keys together.
    const productKeys = isNedbankTcs
      ? ['funeral_cover_tcs', 'funeral_fixed']
      : [schedule.product_key];

    const apps = await QApps.selectApplicationsForBatchExportV2({
      productKeys,
      statusList,
      sinceSubmittedAt,
      untilSubmittedAt: null,
      limit: 50000,
    });

    logger.info('Scheduled SFTP batch export starting', {
      scheduleId,
      scheduleName: schedule.name,
      productKey: schedule.product_key,
      mode: schedule.lookback_mode,
      sinceSubmittedAt,
      rowCount: apps.length,
    });

    // 4. Build the local CSV file
    const tmpDir = join(tmpdir(), `sftp-batch-${randomBytes(8).toString('hex')}`);
    await fs.mkdir(tmpDir, { recursive: true });

    const now = new Date();
    // YYYYMMDD — used as the default date-only suffix
    const dateOnly = now.toISOString().slice(0, 10).replace(/-/g, '');
    // YYYYMMDD-HHMMSS — fallback when same-day file already exists
    const fullTs = now.toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');

    // Use the custom file_name_prefix when set; otherwise fall back to the
    // slugified schedule name so existing schedules are unaffected.
    const rawPrefix = schedule.file_name_prefix
      ? String(schedule.file_name_prefix).trim()
      : String(schedule.name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const slug = rawPrefix || 'schedule';
    const ext = (schedule.file_extension || 'csv').replace(/^\./, '');

    // Compute the SFTP product folder once — reused for existence check and upload.
    const productFolder = join(
      sftpConfig.rootPath,
      isNedbankTcs ? 'funeral_nedbank_tcs' : schedule.product_key
    ).replace(/\\/g, '/');

    let csvFilename: string;
    if (schedule.static_filename) {
      // Fixed name — always overwrite.
      csvFilename = `${slug}.${ext}`;
    } else {
      // Default to date-only suffix. Promote to full timestamp only if a
      // same-day file already exists on SFTP (second run on the same day).
      const dateFilename = `${slug}_${dateOnly}.${ext}`;
      const remoteDatePath = join(productFolder, dateFilename).replace(/\\/g, '/');

      let dateFileExists = false;
      try {
        await this.sftpService.connect(sftpConfig);
        dateFileExists = await this.sftpService.fileExists(remoteDatePath);
      } catch {
        // If we can't reach the server at this point, treat as not exists
        // and proceed — the upload step will surface the real error.
      } finally {
        try { await this.sftpService.disconnect(); } catch { /* best effort */ }
      }

      csvFilename = dateFileExists
        ? `${slug}_${fullTs}.${ext}`
        : dateFilename;
    }
    const csvPath = join(tmpDir, csvFilename);

    // 4a. Resolve the dynamic application_answers columns from the
    //     active form schema for this product. The list is also unioned
    //     with any historical field_keys observed in application_answers
    //     for that product so legacy data still appears in the export.
    const productId = apps[0]?.product_id ?? null;
    const dynamicAnswerKeys = productId
      ? await getProductFieldKeys(productId, schedule.product_key)
      : [];

    // 4b. Static header block - canonical, ordered. Keeps the original 15
    //     columns first so existing consumers that read by header name
    //     keep working; everything new is appended.
    const STATIC_HEADERS: Array<{ id: string; title: string }> = [
      { id: 'application_id', title: 'application_id' },
      { id: 'product_key', title: 'product_key' },
      { id: 'product_name', title: 'product_name' },
      { id: 'status', title: 'status' },
      { id: 'application_type', title: 'application_type' },
      { id: 'submitted_at', title: 'submitted_at' },
      { id: 'created_at', title: 'created_at' },
      { id: 'updated_at', title: 'updated_at' },
      { id: 'user_id', title: 'user_id' },
      { id: 'user_email', title: 'user_email' },
      { id: 'user_first_name', title: 'user_first_name' },
      { id: 'user_last_name', title: 'user_last_name' },
      { id: 'user_full_name', title: 'user_full_name' },
      { id: 'user_cell_phone', title: 'user_cell_phone' },
      { id: 'user_id_number', title: 'user_id_number' },
      { id: 'user_kyc_status', title: 'user_kyc_status' },
      { id: 'user_kyc_passed_at', title: 'user_kyc_passed_at' },

      // Identity
      { id: 'identity_title', title: 'identity_title' },
      { id: 'identity_first_name', title: 'identity_first_name' },
      { id: 'identity_middle_name', title: 'identity_middle_name' },
      { id: 'identity_last_name', title: 'identity_last_name' },
      { id: 'identity_date_of_birth', title: 'identity_date_of_birth' },
      { id: 'identity_sex', title: 'identity_sex' },
      { id: 'identity_nationality', title: 'identity_nationality' },
      { id: 'identity_place_of_birth', title: 'identity_place_of_birth' },
      { id: 'identity_country_of_birth', title: 'identity_country_of_birth' },
      { id: 'identity_residence_status', title: 'identity_residence_status' },
      { id: 'identity_marital_status', title: 'identity_marital_status' },
      { id: 'identity_married_in_community_of_property', title: 'identity_married_in_community_of_property' },
      { id: 'identity_spouse_first_name', title: 'identity_spouse_first_name' },
      { id: 'identity_spouse_last_name', title: 'identity_spouse_last_name' },
      { id: 'identity_spouse_id_number', title: 'identity_spouse_id_number' },
      { id: 'identity_spouse_date_of_birth', title: 'identity_spouse_date_of_birth' },
      { id: 'identity_qualification_level', title: 'identity_qualification_level' },
      { id: 'identity_has_multiple_citizenships', title: 'identity_has_multiple_citizenships' },
      { id: 'identity_is_us_citizen', title: 'identity_is_us_citizen' },
      { id: 'identity_has_foreign_tax_obligations', title: 'identity_has_foreign_tax_obligations' },
      { id: 'identity_compliance_details', title: 'identity_compliance_details' },
      { id: 'identity_id_type', title: 'identity_id_type' },
      { id: 'identity_id_number', title: 'identity_id_number' },
      { id: 'identity_cis_number', title: 'identity_cis_number' },
      { id: 'identity_passport_issue_date', title: 'identity_passport_issue_date' },
      { id: 'identity_passport_expiry_date', title: 'identity_passport_expiry_date' },
      { id: 'identity_passport_issue_place', title: 'identity_passport_issue_place' },
      { id: 'identity_passport_issue_country', title: 'identity_passport_issue_country' },
      { id: 'identity_verification_source', title: 'identity_verification_source' },
      { id: 'identity_verified_at', title: 'identity_verified_at' },
      { id: 'identity_verified_by_agent_id', title: 'identity_verified_by_agent_id' },
      { id: 'identity_confidence_score', title: 'identity_confidence_score' },

      // Residential address (primary)
      { id: 'residential_unit_number', title: 'residential_unit_number' },
      { id: 'residential_building_name', title: 'residential_building_name' },
      { id: 'residential_street_number', title: 'residential_street_number' },
      { id: 'residential_street_name', title: 'residential_street_name' },
      { id: 'residential_address_line_1', title: 'residential_address_line_1' },
      { id: 'residential_address_line_2', title: 'residential_address_line_2' },
      { id: 'residential_suburb', title: 'residential_suburb' },
      { id: 'residential_city', title: 'residential_city' },
      { id: 'residential_region', title: 'residential_region' },
      { id: 'residential_postal_code', title: 'residential_postal_code' },
      { id: 'residential_country', title: 'residential_country' },
      { id: 'residential_is_primary', title: 'residential_is_primary' },

      // Postal address (primary)
      { id: 'postal_unit_number', title: 'postal_unit_number' },
      { id: 'postal_building_name', title: 'postal_building_name' },
      { id: 'postal_street_number', title: 'postal_street_number' },
      { id: 'postal_street_name', title: 'postal_street_name' },
      { id: 'postal_address_line_1', title: 'postal_address_line_1' },
      { id: 'postal_address_line_2', title: 'postal_address_line_2' },
      { id: 'postal_suburb', title: 'postal_suburb' },
      { id: 'postal_city', title: 'postal_city' },
      { id: 'postal_region', title: 'postal_region' },
      { id: 'postal_postal_code', title: 'postal_postal_code' },
      { id: 'postal_country', title: 'postal_country' },
      { id: 'postal_is_primary', title: 'postal_is_primary' },

      // Employment (latest)
      { id: 'employment_status', title: 'employment_status' },
      { id: 'employment_income_sources', title: 'employment_income_sources' },
      { id: 'employment_occupation', title: 'employment_occupation' },
      { id: 'employment_designation', title: 'employment_designation' },
      { id: 'employment_employer_name', title: 'employment_employer_name' },
      { id: 'employment_income_frequency', title: 'employment_income_frequency' },
      { id: 'employment_total_monthly_income', title: 'employment_total_monthly_income' },
      { id: 'employment_married_in_community_of_property', title: 'employment_married_in_community_of_property' },
      { id: 'employment_srcfunds_salary', title: 'employment_srcfunds_salary' },
      { id: 'employment_srcfunds_business', title: 'employment_srcfunds_business' },
      { id: 'employment_srcfunds_investment', title: 'employment_srcfunds_investment' },
      { id: 'employment_srcfunds_pension', title: 'employment_srcfunds_pension' },
      { id: 'employment_srcfunds_other', title: 'employment_srcfunds_other' },
      { id: 'employment_srcfunds_other_description', title: 'employment_srcfunds_other_description' },

      // KYC summary (session + liveness + latest selfie comparison + risk)
      { id: 'kyc_session_id', title: 'kyc_session_id' },
      { id: 'kyc_session_external_id', title: 'kyc_session_external_id' },
      { id: 'kyc_kind', title: 'kyc_kind' },
      { id: 'kyc_document_type', title: 'kyc_document_type' },
      { id: 'kyc_status', title: 'kyc_status' },
      { id: 'kyc_processed_at', title: 'kyc_processed_at' },
      { id: 'kyc_notes', title: 'kyc_notes' },

      { id: 'liveness_aws_session_id', title: 'liveness_aws_session_id' },
      { id: 'liveness_status', title: 'liveness_status' },
      { id: 'liveness_confidence_score', title: 'liveness_confidence_score' },
      { id: 'liveness_confidence_threshold', title: 'liveness_confidence_threshold' },
      { id: 'liveness_selfie_similarity', title: 'liveness_selfie_similarity' },
      { id: 'liveness_id_front_similarity', title: 'liveness_id_front_similarity' },
      { id: 'liveness_verified_at', title: 'liveness_verified_at' },

      { id: 'latest_selfie_compared_to', title: 'latest_selfie_compared_to' },
      { id: 'latest_selfie_similarity', title: 'latest_selfie_similarity' },
      { id: 'latest_selfie_threshold', title: 'latest_selfie_threshold' },
      { id: 'latest_selfie_passed', title: 'latest_selfie_passed' },

      { id: 'risk_event_count', title: 'risk_event_count' },
      { id: 'risk_event_max_score', title: 'risk_event_max_score' },
      { id: 'risk_events_summary_json', title: 'risk_events_summary_json' },
    ];

    const dynamicHeaders = dynamicAnswerKeys.map((d) => ({
      id: `answer_${d.key}`,
      title: `answer_${d.key}`,
    }));

    // Product-specific header override: Funeral TCS / Fixed products support two
    // fixed-column layouts selectable per schedule via export_format:
    //   'NEDBANK_TCS' → 23-column fixed-width Nedbank format (combined TCS+Fixed)
    //   'STANDARD'    → existing 131-column layout (default)
    // All other products always use the generic STATIC_HEADERS + dynamic answer_* columns.
    // (isFuneral and isNedbankTcs are computed above, before the query.)
    const headers = isNedbankTcs
      ? (NEDBANK_TCS_HEADERS as Array<{ id: string; title: string }>)
      : isFuneral
        ? (FUNERAL_TCS_FIXED_HEADERS as Array<{ id: string; title: string }>)
        : [...STATIC_HEADERS, ...dynamicHeaders];

    // Use the file-writer flavor so wide+long sheets don't blow memory
    const csvWriter = createObjectCsvWriter({
      path: csvPath,
      header: headers,
      // Emit the UTF-8 BOM so Excel opens the file correctly
      encoding: 'utf8',
    });

    // 4c. Bulk-fetch answers + risk aggregates for the page
    const applicationIds = apps.map((a: any) => a.application_id);
    const sessionIds = apps
      .map((a: any) => a.kyc_session_id)
      .filter((sid: any): sid is string | number => sid !== null && sid !== undefined);

    const [answersByApp, sectionsByApp, riskBySession] = await Promise.all([
      QApps.fetchAnswersForApplications(applicationIds),
      QApps.fetchSectionAnswersForApplications(applicationIds),
      QApps.fetchRiskAggregatesBySession(sessionIds),
    ]);

    // 4d. Build records. csv-writer will skip any header id not present.
    const records = apps.map((a: any) => {
      const appId = String(a.application_id);
      const merged: Record<string, unknown> = {
        ...(sectionsByApp.get(appId) || {}),
        ...(answersByApp.get(appId) || {}),
      };

      // Funeral TCS / Fixed: use the selected fixed-column row builder
      if (isNedbankTcs) {
        return buildNedbankTcsRow(a as Record<string, unknown>, merged);
      }
      if (isFuneral) {
        return buildFuneralTcsFixedRow(a as Record<string, unknown>, merged);
      }

      const risk = a.kyc_session_id ? riskBySession.get(String(a.kyc_session_id)) : null;

      const row: Record<string, unknown> = {
        // Application meta
        application_id: a.application_id,
        product_key: a.product_key ?? '',
        product_name: a.product_name ?? '',
        status: a.status ?? '',
        application_type: a.application_type ?? '',
        // Prefer the canonical stamp; fall back to the workflow-derived
        // effective stamp so legacy rows whose submitted_at is NULL still
        // export a meaningful value.
        submitted_at: (a.submitted_at || a.effective_submitted_at)
          ? new Date(a.submitted_at || a.effective_submitted_at).toISOString()
          : '',
        created_at: a.created_at ? new Date(a.created_at).toISOString() : '',
        updated_at: a.updated_at ? new Date(a.updated_at).toISOString() : '',

        // User
        user_id: a.user_id ?? '',
        user_email: a.user_email ?? '',
        user_first_name: a.user_first_name ?? '',
        user_last_name: a.user_last_name ?? '',
        user_full_name: a.user_full_name ?? '',
        user_cell_phone: a.user_cell_phone ?? '',
        user_id_number: a.user_id_number ?? '',
        user_kyc_status: a.user_kyc_status ?? '',
        user_kyc_passed_at: a.user_kyc_passed_at ? new Date(a.user_kyc_passed_at).toISOString() : '',

        // Risk aggregates
        risk_event_count: risk?.count ?? 0,
        risk_event_max_score: risk?.maxScore ?? 0,
        risk_events_summary_json: risk?.summary?.length ? JSON.stringify(risk.summary) : '',
      };

      // Spread the joined columns whose values map 1:1 onto the static header
      // ids (anything starting with identity_ / residential_ / postal_ /
      // employment_ / kyc_ / liveness_ / latest_selfie_).
      for (const h of STATIC_HEADERS) {
        if (row[h.id] !== undefined) continue;
        const v = (a as Record<string, unknown>)[h.id];
        row[h.id] = formatCellValue(v);
      }

      // Dynamic answer columns
      for (const d of dynamicAnswerKeys) {
        const colId = `answer_${d.key}`;
        let v: unknown;
        if (d.isRepeater && d.sectionKey) {
          v = (merged as Record<string, unknown>)[`__section__${d.sectionKey}`];
        } else {
          v = (merged as Record<string, unknown>)[d.key];
          if (v === undefined && d.sectionKey) {
            // Some products store dotted keys: "section.field"
            v = (merged as Record<string, unknown>)[`${d.sectionKey}.${d.key}`];
          }
        }
        row[colId] = formatCellValue(v);
      }

      return row;
    });

    await csvWriter.writeRecords(records);

    // Prepend BOM so Excel renders the file in UTF-8
    const existing = await fs.readFile(csvPath);
    if (existing.length === 0 || existing[0] !== 0xef) {
      const bom = Buffer.from([0xef, 0xbb, 0xbf]);
      await fs.writeFile(csvPath, Buffer.concat([bom, existing]));
    }

    // 5. Compute the new watermark BEFORE we upload (so we don't lose it on
    //    a partial failure). Only set if the batch had rows. Read the
    //    workflow-derived `effective_submitted_at` so legacy rows whose
    //    `applications.submitted_at` is NULL still advance the watermark and
    //    don't get exported again on the next INCREMENTAL run.
    let watermarkSubmittedAt: Date | null = null;
    if (records.length > 0) {
      const last = apps[apps.length - 1]!;
      const lastStamp = last.submitted_at ?? last.effective_submitted_at ?? null;
      watermarkSubmittedAt = lastStamp ? new Date(lastStamp) : null;
    }

    // 6. Insert the sftp_exports row up front so failures are tracked by the
    //    existing SftpRetryWorker
    const insertResult = await QSftpExports.insertBatchSftpExport({
      scheduleId,
      productKey: schedule.product_key,
      csvFilename,
      maxAttempts: sftpConfig.maxRetryAttempts || 6,
      rowCount: records.length,
      sftpConfigId: String(schedule.sftp_config_id),
    });
    const exportId = String(insertResult[0]!.id);

    try {
      // 7. Upload to SFTP using the schedule's bound config.
      //    productFolder was computed above (before filename resolution).
      const remotePath = join(productFolder, csvFilename).replace(/\\/g, '/');

      try {
        await this.sftpService.connect(sftpConfig);
        await this.sftpService.ensureDirectory(productFolder);
        await this.sftpService.uploadFile(csvPath, remotePath);
      } finally {
        try { await this.sftpService.disconnect(); } catch { /* best effort */ }
      }

      // 8. Mark export success + read file size for the audit row
      let fileSize = 0;
      try { fileSize = statSync(csvPath).size; } catch { /* not fatal */ }
      await QSftpExports.markBatchSftpExportSuccess({ exportId, remoteCsvPath: remotePath, fileSize });

      logger.info('Scheduled SFTP batch export succeeded', {
        scheduleId,
        exportId,
        remotePath,
        rowCount: records.length,
      });

      if (sftpConfig.successNotificationEmail) {
        try {
          await sendSftpExportSuccessEmail({
            to: sftpConfig.successNotificationEmail,
            exportId,
            productKey: schedule.product_key,
            fileName: csvFilename,
            rowCount: records.length,
            completedAt: new Date(),
          });
        } catch (emailErr: any) {
          logger.warn('Failed to send SFTP export success email', { exportId, error: emailErr?.message });
        }
      }

      return {
        exportId,
        rowCount: records.length,
        remoteCsvPath: remotePath,
        watermarkSubmittedAt,
      };
    } catch (err: any) {
      // Batch exports cannot be automatically retried by SftpRetryWorker (which
      // only handles per-application exports). Mark as FAILED directly so the
      // admin can see the failure and re-run via "Run Now" on the schedule.
      if (exportId) {
        try {
          await QSftpExports.markBatchSftpExportFailed({
            exportId,
            errorMessage: err?.message || String(err),
          });
        } catch (updateErr: any) {
          logger.warn('Failed to mark batch export as failed', { exportId, updateErr: updateErr?.message });
        }
      }
      throw err;
    } finally {
      // Cleanup local temp dir
      try {
        await fs.rm(tmpDir, { recursive: true, force: true });
      } catch (cleanupError) {
        logger.warn('Failed to cleanup batch export temp directory', { error: cleanupError, tmpDir });
      }
    }
  }
}

/**
 * Coerce any joined / answer value into a CSV-safe string. Dates render as
 * ISO; objects and arrays are JSON-stringified; null/undefined collapse to
 * empty string; booleans render as 'true'/'false'.
 */
function formatCellValue(v: unknown): string | number {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

