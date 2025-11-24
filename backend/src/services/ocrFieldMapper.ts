import { AppDataSource } from '../config/typeorm.ops';
import { getAwsConfig } from './awsConfig';

export interface MappedField {
  path: string;
  value: any;
  confidence: number;
}

export interface OcrMappingResult {
  mappedFields: Record<string, any>;
  confidence: Record<string, number>;
  lowConfidenceFields: string[];
}

export interface AvailableOcrData {
  documentKey: string;
  documentId: number;
  status: string;
  fields: MappedField[];
  avgConfidence: number;
  needsReview: boolean;
}

/**
 * Set nested value in object using dot notation
 * Example: setNestedValue({}, 'banking.accountNumber', '123456') => { banking: { accountNumber: '123456' } }
 */
function setNestedValue(obj: any, path: string, value: any): void {
  const keys = path.split('.');
  let current = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (!key) continue;
    if (!current[key]) {
      current[key] = {};
    }
    current = current[key];
  }

  const lastKey = keys[keys.length - 1];
  if (lastKey) {
    current[lastKey] = value;
  }
}

/**
 * Map OCR query results to form field paths using dot notation
 * 
 * @param applicationId - Application ID
 * @param documentKey - Document key from form definition
 * @returns Mapped fields with confidence scores
 */
export async function mapOcrToFormFields(
  applicationId: number,
  documentKey: string
): Promise<OcrMappingResult> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Get application to find product
  const app = await AppDataSource.query(
    'SELECT TOP 1 product_id FROM applications WHERE id=@0',
    [applicationId]
  );

  if (!app.length) {
    throw new Error('Application not found');
  }

  // Get product form definition
  const product = await AppDataSource.query(
    'SELECT TOP 1 form_definition FROM products WHERE id=@0',
    [app[0].product_id]
  );

  if (!product.length) {
    throw new Error('Product not found');
  }

  const formDef = JSON.parse(product[0].form_definition || '{}');
  const docDef = formDef.documents?.find((d: any) => d.key === documentKey);

  if (!docDef || !docDef.ocr || !docDef.ocr.queries) {
    throw new Error('Document OCR configuration not found');
  }

  // Get uploaded document
  const docs = await AppDataSource.query(
    'SELECT TOP 1 id FROM application_documents WHERE application_id=@0 AND doc_key=@1',
    [applicationId, documentKey]
  );

  if (!docs.length) {
    throw new Error('Document not uploaded');
  }

  const documentId = docs[0].id;

  // Get OCR results
  const ocrResults = await AppDataSource.query(
    'SELECT TOP 1 query_results, status FROM document_ocr WHERE application_document_id=@0',
    [documentId]
  );

  if (!ocrResults.length || ocrResults[0].status !== 'COMPLETED') {
    throw new Error('OCR processing not completed');
  }

  const queryResults = ocrResults[0].query_results 
    ? JSON.parse(ocrResults[0].query_results) 
    : {};

  // Map query results to form fields
  const mappedFields: Record<string, any> = {};
  const confidence: Record<string, number> = {};
  const lowConfidenceFields: string[] = [];

  const confidenceThreshold = await getAwsConfig('OCR_CONFIDENCE_THRESHOLD', 90);

  for (const query of docDef.ocr.queries) {
    const result = queryResults[query.alias];
    
    if (result && query.mapTo) {
      const value = result.text;
      const conf = result.confidence || 0;

      setNestedValue(mappedFields, query.mapTo, value);
      confidence[query.mapTo] = conf;

      if (conf < confidenceThreshold) {
        lowConfidenceFields.push(query.mapTo);
      }
    }
  }

  return {
    mappedFields,
    confidence,
    lowConfidenceFields
  };
}

/**
 * Apply OCR-extracted data to application answers
 * 
 * @param applicationId - Application ID
 * @param userId - User ID applying the data
 * @param selectedFields - Optional: only apply specific field paths
 * @returns Count of applied and skipped fields
 */
export async function applyOcrDataToApplication(
  applicationId: number,
  userId: string,
  selectedFields?: string[]
): Promise<{ appliedCount: number; skippedCount: number }> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Get all available OCR data for this application
  const availableData = await getAvailableOcrData(applicationId);

  if (availableData.length === 0) {
    throw new Error('No OCR data available');
  }

  let appliedCount = 0;
  let skippedCount = 0;

  // Flatten all fields from all documents
  const allFields: MappedField[] = [];
  for (const doc of availableData) {
    allFields.push(...doc.fields);
  }

  for (const field of allFields) {
    // Skip if selectedFields is provided and this field is not in it
    if (selectedFields && !selectedFields.includes(field.path)) {
      skippedCount++;
      continue;
    }

    // Check if answer already exists
    const existing = await AppDataSource.query(
      'SELECT TOP 1 id FROM application_answers WHERE application_id=@0 AND field_key=@1',
      [applicationId, field.path]
    );

    if (existing.length > 0) {
      // Update existing answer
      await AppDataSource.query(
        'UPDATE application_answers SET field_value=@0 WHERE id=@1',
        [field.value, existing[0].id]
      );
    } else {
      // Insert new answer
      await AppDataSource.query(
        `INSERT INTO application_answers (application_id, field_key, field_value, created_at, updated_at)
         VALUES (@0, @1, @2, GETUTCDATE(), GETUTCDATE())`,
        [applicationId, field.path, field.value]
      );
    }

    appliedCount++;
  }

  console.log(`[OCR Mapper] Applied ${appliedCount} fields to application ${applicationId} by user ${userId}`);

  return { appliedCount, skippedCount };
}

/**
 * Get available OCR extractions for an application
 * 
 * @param applicationId - Application ID
 * @returns Array of available OCR data per document
 */
export async function getAvailableOcrData(applicationId: number): Promise<AvailableOcrData[]> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Get application product
  const app = await AppDataSource.query(
    'SELECT TOP 1 product_id FROM applications WHERE id=@0',
    [applicationId]
  );

  if (!app.length) {
    throw new Error('Application not found');
  }

  // Get product form definition
  const product = await AppDataSource.query(
    'SELECT TOP 1 form_definition FROM products WHERE id=@0',
    [app[0].product_id]
  );

  if (!product.length) {
    throw new Error('Product not found');
  }

  const formDef = JSON.parse(product[0].form_definition || '{}');
  const documentsWithOcr = formDef.documents?.filter((d: any) => d.ocr && d.ocr.queries) || [];

  const result: AvailableOcrData[] = [];
  const confidenceThreshold = await getAwsConfig('OCR_CONFIDENCE_THRESHOLD', 90);

  for (const docDef of documentsWithOcr) {
    // Get uploaded document
    const docs = await AppDataSource.query(
      'SELECT TOP 1 id FROM application_documents WHERE application_id=@0 AND doc_key=@1',
      [applicationId, docDef.key]
    );

    if (docs.length === 0) continue;

    const documentId = docs[0].id;

    // Get OCR results
    const ocrResults = await AppDataSource.query(
      'SELECT TOP 1 query_results, status FROM document_ocr WHERE application_document_id=@0',
      [documentId]
    );

    if (ocrResults.length === 0 || ocrResults[0].status !== 'COMPLETED') {
      continue;
    }

    const queryResults = ocrResults[0].query_results 
      ? JSON.parse(ocrResults[0].query_results) 
      : {};

    // Map to fields array
    const fields: MappedField[] = [];
    let totalConfidence = 0;
    let confidenceCount = 0;

    for (const query of docDef.ocr.queries) {
      const result = queryResults[query.alias];
      
      if (result && query.mapTo) {
        const conf = result.confidence || 0;
        fields.push({
          path: query.mapTo,
          value: result.text,
          confidence: conf
        });
        
        totalConfidence += conf;
        confidenceCount++;
      }
    }

    const avgConfidence = confidenceCount > 0 ? totalConfidence / confidenceCount : 0;
    const needsReview = avgConfidence < confidenceThreshold;

    result.push({
      documentKey: docDef.key,
      documentId,
      status: ocrResults[0].status,
      fields,
      avgConfidence,
      needsReview
    });
  }

  return result;
}

