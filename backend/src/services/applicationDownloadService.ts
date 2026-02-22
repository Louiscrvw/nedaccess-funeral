import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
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

export class ApplicationDownloadService {
  /**
   * Generate a download package containing CSV and documents ZIP
   */
  async generateDownloadPackage(applicationId: string): Promise<{
    zipPath: string;
    filename: string;
    cleanup: () => Promise<void>;
  }> {
    const tmpDir = join(tmpdir(), `download-${randomBytes(8).toString('hex')}`);

    try {
      // Create temporary directory
      await fs.mkdir(tmpDir, { recursive: true });
      logger.info(`Created temporary directory for download: ${tmpDir}`, { applicationId });

      // Fetch application data
      const appData = await this.fetchApplicationData(applicationId);
      if (!appData) {
        throw new Error(`Application ${applicationId} not found`);
      }

      // Generate filenames
      const csvFilename = `application_${applicationId}.csv`;
      const docsZipFilename = `application_${applicationId}_documents.zip`;
      const packageFilename = `application_${applicationId}_package.zip`;
      
      const csvPath = join(tmpDir, csvFilename);
      const docsZipPath = join(tmpDir, docsZipFilename);
      const packagePath = join(tmpDir, packageFilename);

      // Generate CSV
      await this.generateApplicationCsv(appData, csvPath);
      logger.info(`Generated CSV: ${csvPath}`, { applicationId });

      // Bundle documents into ZIP
      await this.bundleDocuments(appData, docsZipPath);
      logger.info(`Generated documents ZIP: ${docsZipPath}`, { applicationId });

      // Create package ZIP containing both CSV and documents ZIP
      await this.createPackageZip(csvPath, docsZipPath, packagePath, csvFilename, docsZipFilename);
      logger.info(`Generated package ZIP: ${packagePath}`, { applicationId });

      // Return package path and cleanup function
      return {
        zipPath: packagePath,
        filename: packageFilename,
        cleanup: async () => {
          try {
            await fs.rm(tmpDir, { recursive: true, force: true });
            logger.debug(`Cleaned up temporary directory: ${tmpDir}`);
          } catch (cleanupError) {
            logger.warn('Failed to cleanup temporary directory', { error: cleanupError, tmpDir });
          }
        }
      };
    } catch (error) {
      // Cleanup on error
      try {
        await fs.rm(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
      throw error;
    }
  }

  /**
   * Fetch application data with all related information
   */
  private async fetchApplicationData(applicationId: string): Promise<ApplicationData | null> {
    const { getApplicationForWorkflow } = await import('../queries/applications');
    const result = await getApplicationForWorkflow(Number(applicationId));
    
    if (!result || result.length === 0) {
      return null;
    }
    
    const tableName = 'applications'; // Post-migration: unified table
    const answersTable = 'application_answers'; // Unified table for all applications
    
    const apps = await AppDataSource.query(
      `SELECT 
        a.id as application_id,
        a.user_id,
        u.email as user_email,
        a.product_key,
        p.name as product_name,
        wi.current_state as status,
        a.submitted_at,
        a.created_at,
        k.status as kyc_status,
        k.passed_at as kyc_passed_at
       FROM ${tableName} a
       INNER JOIN users u ON a.user_id = u.id
       LEFT JOIN products p ON a.product_key = p.key_slug
       LEFT JOIN kyc_sessions k ON a.kyc_session_id = k.id
       LEFT JOIN workflow_instances wi ON wi.application_id = a.id
       WHERE a.id = @0`,
      [applicationId]
    );

    if (apps.length === 0) {
      return null;
    }

    const app = apps[0];

    // Fetch answers from correct table
    const answers = await AppDataSource.query(
      `SELECT field_key, field_value FROM ${answersTable} WHERE application_id = @0`,
      [applicationId]
    );

    const answersMap: Record<string, any> = {};
    for (const ans of answers) {
      try {
        answersMap[ans.field_key] = JSON.parse(ans.field_value);
      } catch {
        answersMap[ans.field_key] = ans.field_value;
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
   * Create package ZIP containing both CSV and documents ZIP
   */
  private async createPackageZip(
    csvPath: string,
    docsZipPath: string,
    packagePath: string,
    csvFilename: string,
    docsZipFilename: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const output = createWriteStream(packagePath);
      const archive = archiver('zip', { zlib: { level: 9 } });

      output.on('close', () => {
        resolve();
      });

      archive.on('error', (err) => {
        reject(err);
      });

      archive.pipe(output);

      // Add CSV file
      archive.file(csvPath, { name: csvFilename });

      // Add documents ZIP file
      archive.file(docsZipPath, { name: docsZipFilename });

      archive.finalize();
    });
  }
}

