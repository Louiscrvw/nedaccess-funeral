import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { processDocument, createPendingOcrRecord, type OcrConfig } from './documentOcrService';
import { getOcrQueue, isOcrQueueAvailable } from '../config/queue';
import { audit } from './audit';
import { isOcrEnabled } from './featureFlags';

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
 * @param applicationId - The application ID
 * @param newState - The workflow state that triggered OCR
 * @param forceAllDocuments - If true, process all OCR-enabled documents regardless of triggerState (used for manual retry)
 */
export async function triggerDocumentOcr(applicationId: number, newState: string, forceAllDocuments: boolean = false): Promise<void> {
  try {
    // Check database flag with env fallback
    const ocrEnabled = await isOcrEnabled();
    if (!ocrEnabled) {
      console.log('[OCR_TRIGGER] OCR disabled via system settings - skipping OCR processing');
      return;
    }
    console.log(`[OCR_TRIGGER] Checking for OCR triggers for application ${applicationId} in state ${newState}`);

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // 1. Check which table this application is in (regular or agent)
    const { lookupApplication } = await import('../queries/applications');
    const appLookup = await lookupApplication(applicationId, 'product_id');

    if (!appLookup) {
      console.log(`[OCR_TRIGGER] Application ${applicationId} not found in either table`);
      return;
    }

    // 2. Get product and form definition
    const appRows = await AppDataSource.query(
      `SELECT TOP 1 p.key_slug, fd.json_schema as form_definition
       FROM products p 
       LEFT JOIN form_definitions fd ON fd.product_id = p.id AND fd.is_active = 1
       WHERE p.id=@0`,
      [appLookup.app.product_id]
    );

    if (!appRows || appRows.length === 0) {
      console.log(`[OCR_TRIGGER] Product/form definition not found for application ${applicationId}`);
      return;
    }

    const productKey = appRows[0].key_slug;
    const isAgentApplication = appLookup.isAgentApplication;
    
    console.log(`[OCR_TRIGGER] Application ${applicationId}: product="${productKey}", isAgentApplication=${isAgentApplication}`);
    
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
    // If forceAllDocuments is true (manual retry), process all OCR-enabled documents
    const documentsToProcess = forceAllDocuments
      ? formDef.documents.filter(doc => doc.ocr?.enabled === true)
      : formDef.documents.filter(doc => doc.ocr?.enabled === true && doc.ocr?.triggerState === newState);

    if (documentsToProcess.length === 0) {
      const stateInfo = forceAllDocuments ? '' : ` in state ${newState}`;
      console.log(`[OCR_TRIGGER] No documents configured for OCR${stateInfo}`);
      return;
    }

    const stateInfo = forceAllDocuments ? ' (manual retry - all OCR-enabled documents)' : ` for state ${newState}`;
    console.log(`[OCR_TRIGGER] Found ${documentsToProcess.length} documents to process${stateInfo}: [${documentsToProcess.map(d => d.key).join(', ')}]`);

    // 3. Get uploaded documents for this application matching the doc keys
    // NOTE: After SQL migration, ALL documents are in unified 'application_documents' table
    // regardless of application_type (AGENT vs USER)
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

    console.log(`[OCR_TRIGGER] Found ${uploadedDocs.length} uploaded documents to process: [${uploadedDocs.map((d: any) => `${d.doc_key}(id=${d.id})`).join(', ')}]`);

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
        // NOTE: After SQL migration, pass false for isAgentApplication since all documents
        // are now in unified application_documents table (use application_document_id FK)
        await createPendingOcrRecord(uploadedDoc.id, ocrConfig, uploadedDoc.doc_key, applicationId, false);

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
            isAgentDocument: false,  // Always false - unified table
          }, {
            priority,
            // Use timestamp to make job ID unique for retries
            jobId: `ocr-app${applicationId}-doc${uploadedDoc.id}-${Date.now()}`,
          });
          console.log(`[OCR_TRIGGER] Enqueued OCR job for document ${uploadedDoc.id} (${uploadedDoc.doc_key}) app=${applicationId} priority=${priority}`);
        } else {
          // Fallback: process in background without blocking workflow transition
        setImmediate(async () => {
          try {
            await processDocument(uploadedDoc.id, ocrConfig, false);  // Always false - unified table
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

/**
 * Get OCR-enabled documents for an application's product
 * Returns structured info about which documents have OCR configured
 */
export async function getOcrEnabledDocuments(
  applicationId: number
): Promise<{
  hasOcrEnabled: boolean;
  documents: Array<{ key: string; mode: string; triggerState: string }>;
  productKey: string;
}> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // 1. Get application and product info
  const { lookupApplication } = await import('../queries/applications');
  const appLookup = await lookupApplication(applicationId, 'product_id');

  if (!appLookup) {
    return { hasOcrEnabled: false, documents: [], productKey: '' };
  }

  // 2. Get product and form definition
  const appRows = await AppDataSource.query(
    `SELECT TOP 1 p.key_slug, fd.json_schema as form_definition
     FROM products p 
     LEFT JOIN form_definitions fd ON fd.product_id = p.id AND fd.is_active = 1
     WHERE p.id=@0`,
    [appLookup.app.product_id]
  );

  if (!appRows || appRows.length === 0) {
    return { hasOcrEnabled: false, documents: [], productKey: '' };
  }

  const productKey = appRows[0].key_slug;
  let formDef: FormDefinition;

  try {
    formDef = JSON.parse(appRows[0].form_definition || '{}');
  } catch (err) {
    console.error(`[OCR_INFO] Failed to parse form definition for product ${productKey}:`, err);
    return { hasOcrEnabled: false, documents: [], productKey };
  }

  if (!formDef || !formDef.documents || !Array.isArray(formDef.documents)) {
    return { hasOcrEnabled: false, documents: [], productKey };
  }

  // 3. Extract OCR-enabled documents
  const ocrDocs = formDef.documents
    .filter(doc => doc.ocr?.enabled === true)
    .map(doc => ({
      key: doc.key,
      mode: doc.ocr!.mode,
      triggerState: doc.ocr!.triggerState
    }));

  return {
    hasOcrEnabled: ocrDocs.length > 0,
    documents: ocrDocs,
    productKey
  };
}

