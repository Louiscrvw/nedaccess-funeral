import { AppDataSource } from '../config/typeorm.ops';
import { processDocument, createPendingOcrRecord, type OcrConfig } from './documentOcrService';
import { getOcrQueue, isOcrQueueAvailable } from '../config/queue';
import { audit } from './audit';

interface DocumentDefinition {
  key: string;
  label: string;
  required?: boolean;
  ocr?: {
    enabled: boolean;
    mode: 'DETECT_TEXT' | 'ANALYZE_DOCUMENT' | 'ANALYZE_ID' | 'QUERIES';
    triggerState: string;
    queries?: Array<{ alias: string; text: string }>;
  };
}

interface FormDefinition {
  documents?: DocumentDefinition[];
}

/**
 * Trigger OCR processing for documents when application transitions to a specific workflow state
 */
export async function triggerDocumentOcr(applicationId: number, newState: string): Promise<void> {
  try {
    console.log(`[OCR_TRIGGER] Checking for OCR triggers for application ${applicationId} in state ${newState}`);

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // 1. Get product form definition for this application
    // Form definition is stored in form_definitions.json_schema, not products table
    const appRows = await AppDataSource.query(
      `SELECT TOP 1 p.key_slug, fd.json_schema as form_definition
       FROM applications a 
       JOIN products p ON p.id = a.product_id 
       LEFT JOIN form_definitions fd ON fd.product_id = p.id AND fd.is_active = 1
       WHERE a.id=@0`,
      [applicationId]
    );

    if (!appRows || appRows.length === 0) {
      console.log(`[OCR_TRIGGER] Application ${applicationId} not found`);
      return;
    }

    const productKey = appRows[0].key_slug;
    let formDef: FormDefinition;

    try {
      formDef = JSON.parse(appRows[0].form_definition || '{}');
    } catch (err) {
      console.error(`[OCR_TRIGGER] Failed to parse form definition for product ${productKey}:`, err);
      return;
    }

    if (!formDef || Object.keys(formDef).length === 0) {
      console.log(`[OCR_TRIGGER] No form definition found for product ${productKey}`);
      return;
    }

    if (!formDef.documents || !Array.isArray(formDef.documents)) {
      console.log(`[OCR_TRIGGER] No documents defined for product ${productKey}`);
      return;
    }

    // 2. Find documents with OCR enabled and matching trigger state
    const documentsToProcess = formDef.documents.filter(
      doc => doc.ocr?.enabled === true && doc.ocr?.triggerState === newState
    );

    if (documentsToProcess.length === 0) {
      console.log(`[OCR_TRIGGER] No documents configured for OCR in state ${newState}`);
      return;
    }

    console.log(`[OCR_TRIGGER] Found ${documentsToProcess.length} documents to process for state ${newState}`);

    // 3. Get uploaded documents for this application matching the doc keys
    const docKeys = documentsToProcess.map(d => d.key);
    const placeholders = docKeys.map((_, i) => `@${i + 1}`).join(',');
    
    const uploadedDocs = await AppDataSource.query(
      `SELECT id, doc_key 
       FROM application_documents 
       WHERE application_id=@0 AND doc_key IN (${placeholders})`,
      [applicationId, ...docKeys]
    );

    if (!uploadedDocs || uploadedDocs.length === 0) {
      console.log(`[OCR_TRIGGER] No uploaded documents found for application ${applicationId}`);
      return;
    }

    console.log(`[OCR_TRIGGER] Found ${uploadedDocs.length} uploaded documents to process`);

    // 4. Queue OCR processing for each document
    let processedCount = 0;
    let skippedCount = 0;

    for (const uploadedDoc of uploadedDocs) {
      const docDef = documentsToProcess.find(d => d.key === uploadedDoc.doc_key);
      if (!docDef || !docDef.ocr) {
        skippedCount++;
        continue;
      }

      const ocrConfig: OcrConfig = {
        mode: docDef.ocr.mode,
        ...(docDef.ocr.queries && { queries: docDef.ocr.queries })
      };

      try {
        // Create PENDING record first (idempotent - won't duplicate)
        // Include doc_key and application_id for the textract worker to identify document type
        await createPendingOcrRecord(uploadedDoc.id, ocrConfig, uploadedDoc.doc_key, applicationId);

        // Try to enqueue to Bull queue, fallback to setImmediate if Redis unavailable
        const ocrQueue = getOcrQueue();
        if (ocrQueue && isOcrQueueAvailable()) {
          // Use Bull queue with priority (bank_statement/payslip = high priority)
          const priority = ['bank_statement', 'payslip'].includes(uploadedDoc.doc_key) ? 1 : 5;
          await ocrQueue.add({
            applicationDocumentId: uploadedDoc.id,
            applicationId: applicationId,
            docKey: uploadedDoc.doc_key,
            mode: ocrConfig.mode,
            queries: ocrConfig.queries,
            priority: priority === 1 ? 'high' : 'normal',
          }, {
            priority,
            jobId: `ocr-${uploadedDoc.id}`, // Deduplication by document ID
          });
          console.log(`[OCR_TRIGGER] Enqueued OCR job for document ${uploadedDoc.id} (${uploadedDoc.doc_key}) priority=${priority}`);
        } else {
          // Fallback: process in background without blocking workflow transition
        setImmediate(async () => {
          try {
            await processDocument(uploadedDoc.id, ocrConfig);
          } catch (err) {
            console.error(`[OCR_TRIGGER] Background processing failed for document ${uploadedDoc.id}:`, err);
          }
        });
          console.log(`[OCR_TRIGGER] Queued OCR via setImmediate for document ${uploadedDoc.id} (Redis unavailable)`);
        }

        processedCount++;

      } catch (err) {
        console.error(`[OCR_TRIGGER] Failed to queue OCR for document ${uploadedDoc.id}:`, err);
        skippedCount++;
      }
    }

    // Audit log
    if (processedCount > 0) {
      await audit({
        actorId: 'system',
        action: 'workflow.ocr.triggered',
        resourceType: 'application',
        resourceId: String(applicationId),
        applicationId: String(applicationId),
        meta: {
          state: newState,
          documentsQueued: processedCount,
          documentsSkipped: skippedCount
        }
      });
    }

    console.log(`[OCR_TRIGGER] Completed: ${processedCount} documents queued, ${skippedCount} skipped`);

  } catch (error) {
    console.error(`[OCR_TRIGGER] Error triggering OCR for application ${applicationId}:`, error);
    // Don't throw - we don't want to block workflow transitions if OCR fails
  }
}

