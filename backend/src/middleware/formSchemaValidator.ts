import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';

interface FieldDefinition {
  key: string;
  type: string;
  required?: boolean;
  min?: number;
  max?: number;
}

interface SectionDefinition {
  key: string;
  fields: FieldDefinition[];
}

/**
 * System fields that are allowed even if not in form schema
 * These are typically set by integrations/backend systems, not users
 */
const SYSTEM_FIELDS = new Set([
  // Loan offer fields
  'loan_amount_approved',
  'loan_amount_offered',
  'interest_rate',
  'interest_rate_percentage',
  'monthly_installment',
  'total_repayable_amount',
  'loan_term_months',
  'loan_term_approved',
  'first_payment_date',
  'final_payment_date',
  'offer_expiry_date',
  'approval_date',
  'decision_date',
  
  // Credit assessment fields
  'credit_score',
  'credit_grade',
  'risk_rating',
  'debt_to_income_ratio',
  
  // Decision fields
  'decision_status',
  'approval_status',
  'rejection_reason',
  'rejection_code',
  'referral_reason',
  'conditions',
  
  // External reference fields
  'external_reference_id',
  'external_application_id',
  'bureau_reference',
  'policy_number',
  
  // Processing metadata
  'processing_notes',
  'underwriter_notes',
  'system_notes',
]);

/**
 * Extract valid field keys from form schema
 * Returns keys in section.field format
 */
function extractValidFieldKeys(sections: SectionDefinition[]): Set<string> {
  const validKeys = new Set<string>();

  for (const section of sections) {
    for (const field of section.fields) {
      // Store as section.field format
      validKeys.add(`${section.key}.${field.key}`);
    }
  }

  return validKeys;
}

/**
 * Validate that answer keys exist in form schema
 * Prevents arbitrary field injection and DoS attacks
 */
export const validateAnswersAgainstSchema = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const { answers, sections } = req.body;
  const productId = req.body.product_id || req.params.productId;

  if (!productId) {
    return res.status(400).json({ error: 'product_id_required' });
  }

  try {
    // Load form schema from database
    const [formDef] = await AppDataSource.query(
      `SELECT fd.id, fd.json_schema 
       FROM form_definitions fd
       WHERE fd.product_id = @0 AND fd.is_active = 1
       ORDER BY fd.created_at DESC`,
      [productId]
    );

    if (!formDef) {
      return res.status(400).json({ error: 'no_active_form_definition' });
    }

    const schema = JSON.parse(formDef.json_schema);
    const validKeys = extractValidFieldKeys(schema.sections || []);

    // Validate answers keys
    if (answers && typeof answers === 'object') {
      const answerKeys = Object.keys(answers);

      // Limit number of fields (prevent DoS)
      if (answerKeys.length > 200) {
        return res.status(400).json({
          error: 'too_many_fields',
          message: 'Maximum 200 fields allowed per request',
        });
      }

      // Check each key exists in schema
      const invalidKeys: string[] = [];
      for (const key of answerKeys) {
        if (!validKeys.has(key)) {
          invalidKeys.push(key);
        }
      }

      if (invalidKeys.length > 0) {
        logger.warn('Invalid fields in integration request', {
          invalidKeys,
          productId,
          apiKey: (req as any).apiKey?.name,
          ip: req.ip,
        });

        return res.status(400).json({
          error: 'invalid_fields',
          message: 'The following fields do not exist in the form schema',
          invalid_fields: invalidKeys,
          hint: 'Only fields defined in the form schema are allowed',
        });
      }
    }

    // Validate sections keys
    if (sections && typeof sections === 'object') {
      const sectionKeys = Object.keys(sections);
      const validSectionKeys = new Set(
        (schema.sections || []).map((s: SectionDefinition) => s.key)
      );

      const invalidSections: string[] = [];
      for (const key of sectionKeys) {
        if (!validSectionKeys.has(key)) {
          invalidSections.push(key);
        }
      }

      if (invalidSections.length > 0) {
        return res.status(400).json({
          error: 'invalid_sections',
          message: 'The following sections do not exist in the form schema',
          invalid_sections: invalidSections,
        });
      }
    }

    // Attach form definition for downstream use
    (req as any).formDefinition = formDef;
    next();
  } catch (error) {
    logger.error('Form schema validation error', { error, productId });
    return res.status(500).json({ error: 'schema_validation_failed' });
  }
};

/**
 * Validate edit-answers request
 * Limits number of edits, validates structure, and validates against form schema
 */
export const validateEditAnswersRequest = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { edits, reason } = req.body;

    if (!Array.isArray(edits) || edits.length === 0) {
      return res.status(400).json({
        error: 'invalid_body',
        message: 'edits must be a non-empty array',
      });
    }

    // Limit number of edits (prevent DoS)
    if (edits.length > 50) {
      return res.status(400).json({
        error: 'too_many_edits',
        message: 'Maximum 50 edits allowed per request',
      });
    }

    // Validate each edit structure
    for (const edit of edits) {
      if (!edit.key || typeof edit.key !== 'string') {
        return res.status(400).json({
          error: 'invalid_edit',
          message: 'Each edit must have a key (string)',
        });
      }

      if (edit.value === undefined) {
        return res.status(400).json({
          error: 'invalid_edit',
          message: 'Each edit must have a value',
        });
      }
    }

    // Validate reason if provided
    if (reason && typeof reason === 'string' && reason.length > 500) {
      return res.status(400).json({
        error: 'reason_too_long',
        message: 'Reason must be 500 characters or less',
      });
    }

    // === SCHEMA VALIDATION ===
    // Get application ID from route params
    const applicationId = Number(req.params.id);
    if (!applicationId || !Number.isFinite(applicationId)) {
      return res.status(400).json({ error: 'invalid_application_id' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if regular or agent application and get product_id
    const regularApp = await AppDataSource.query(
      'SELECT TOP 1 product_id FROM applications WHERE id=@0',
      [applicationId]
    );
    const agentApp = await AppDataSource.query(
      'SELECT TOP 1 product_id FROM agent_applications WHERE id=@0',
      [applicationId]
    );

    let productId: number | null = null;
    if (regularApp.length > 0) {
      productId = regularApp[0].product_id;
    } else if (agentApp.length > 0) {
      productId = agentApp[0].product_id;
    } else {
      return res.status(404).json({ error: 'application_not_found' });
    }

    // Get active form definition for this product
    const formDef = await AppDataSource.query(
      `SELECT TOP 1 json_schema FROM form_definitions 
       WHERE product_id=@0 AND is_active=1 
       ORDER BY created_at DESC`,
      [productId]
    );

    if (!formDef || formDef.length === 0) {
      return res.status(400).json({ error: 'no_active_form_definition' });
    }

    const schema = JSON.parse(formDef[0].json_schema);
    const validKeys = extractValidFieldKeys(schema.sections || []);

    // Validate that all edit keys exist in schema OR are system fields
    const invalidKeys: string[] = [];
    for (const edit of edits) {
      // Allow system fields (set by integrations/backend)
      if (SYSTEM_FIELDS.has(edit.key)) {
        continue;
      }
      
      // Otherwise must exist in form schema
      if (!validKeys.has(edit.key)) {
        invalidKeys.push(edit.key);
      }
    }

    if (invalidKeys.length > 0) {
      logger.warn('Invalid fields in edit-answers request', {
        invalidKeys,
        applicationId,
        productId,
        apiKey: (req as any).apiKey?.name,
        ip: req.ip,
      });

      return res.status(400).json({
        error: 'invalid_fields',
        message: 'The following fields do not exist in the form schema',
        invalid_fields: invalidKeys,
        hint: 'Only fields defined in the form schema are allowed',
      });
    }

    next();
  } catch (error) {
    logger.error('Edit answers validation error', { error });
    return res.status(500).json({ error: 'validation_failed' });
  }
};
