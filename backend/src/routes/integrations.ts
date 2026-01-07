import { Router, type Router as ExpressRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireIntegrationScopeOrRole } from '../middleware/auth';
import { requireApiKey } from '../middleware/apiKey';
import { rateLimit } from '../middleware/rateLimit';
import { validateAnswersAgainstSchema, validateEditAnswersRequest } from '../middleware/formSchemaValidator';
import { logApiKeyRequest } from '../services/apiKeyLogger';
import { fetchAllApplicationsForExport, applicationsToCSV } from '../services/csvExport';
import { transformAnswers } from '../services/answerTransformer';
import { getDocument, streamDocument, generateSignedUrl, getDocumentFilename } from '../services/documentDownloadService';
import { logDocumentAccess, logDocumentAccessFailure } from '../services/documentAuditLog';
import { AppDataSource } from '../config/typeorm.ops';

const router: ExpressRouter = Router();

// Apply rate limiting to all integration endpoints
// 100 requests per 15 minutes per API key
router.use(rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: 'Too many API requests. Please try again later.'
}));

// Document download rate limiter (more restrictive)
// 100 document downloads per 15 minutes per API key
const documentDownloadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: 'Too many document download requests',
});

// NOTE: API key validation and logging is handled per-route
// Each route uses requireApiKey middleware which validates the key
// Then logApiKeyRequest middleware logs the request

// GET /integrations/applications - List and search applications
router.get('/applications', requireApiKey(['applications:read']), logApiKeyRequest, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Parse query parameters
    const status = req.query.status as string | undefined;
    const productId = req.query.product_id ? Number(req.query.product_id) : undefined;
    const productKey = req.query.product_key as string | undefined;
    const userEmail = req.query.user_email as string | undefined;
    const dateFrom = req.query.date_from as string | undefined;
    const dateTo = req.query.date_to as string | undefined;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    
    const offset = (page - 1) * limit;
    
    // Build WHERE clauses
    const whereClauses: string[] = [];
    const params: any[] = [];
    let paramIndex = 0;
    
    if (status) {
      whereClauses.push(`a.status = @${paramIndex}`);
      params.push(status);
      paramIndex++;
    }
    
    if (productId) {
      whereClauses.push(`a.product_id = @${paramIndex}`);
      params.push(productId);
      paramIndex++;
    }
    
    if (productKey) {
      whereClauses.push(`p.key_slug = @${paramIndex}`);
      params.push(productKey);
      paramIndex++;
    }
    
    if (userEmail) {
      whereClauses.push(`u.email = @${paramIndex}`);
      params.push(userEmail);
      paramIndex++;
    }
    
    if (dateFrom) {
      whereClauses.push(`a.created_at >= @${paramIndex}`);
      params.push(dateFrom);
      paramIndex++;
    }
    
    if (dateTo) {
      whereClauses.push(`a.created_at <= @${paramIndex}`);
      params.push(dateTo);
      paramIndex++;
    }
    
    const whereClause = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';
    
    // Query both applications and agent_applications tables
    // Note: agent_applications.client_id references users.id (the client user account)
    // Note: MS SQL Server reuses the same @N parameter values, so no need to duplicate params for UNION
    const countQuery = `
      SELECT COUNT(*) as total FROM (
        SELECT a.id
        FROM applications a
        LEFT JOIN users u ON u.id = a.user_id
        LEFT JOIN products p ON p.id = a.product_id
        ${whereClause}
        UNION ALL
        SELECT a.id
        FROM agent_applications a
        LEFT JOIN users uc ON uc.id = a.client_id
        LEFT JOIN products p ON p.id = a.product_id
        ${whereClause.replace(/u\.email/g, 'uc.email')}
      ) combined
    `;
    
    const [countResult] = await AppDataSource.query(countQuery, params);
    const total = Number(countResult.total);
    
    // Get paginated results from both tables
    // Add offset and limit to params for the pagination clause
    const offsetParamIdx = paramIndex;
    const limitParamIdx = paramIndex + 1;
    
    const dataQuery = `
      SELECT * FROM (
        SELECT 
          a.id, 
          a.user_id, 
          a.product_id, 
          a.status, 
          a.created_at, 
          a.updated_at,
          u.email as user_email,
          p.name as product_name,
          p.key_slug as product_key,
          'regular' as application_type
        FROM applications a
        LEFT JOIN users u ON u.id = a.user_id
        LEFT JOIN products p ON p.id = a.product_id
        ${whereClause}
        UNION ALL
        SELECT 
          a.id, 
          a.client_id as user_id,
          a.product_id, 
          a.status, 
          a.created_at, 
          a.updated_at,
          uc.email as user_email,
          p.name as product_name,
          p.key_slug as product_key,
          'agent' as application_type
        FROM agent_applications a
        LEFT JOIN users uc ON uc.id = a.client_id
        LEFT JOIN products p ON p.id = a.product_id
        ${whereClause.replace(/u\.email/g, 'uc.email')}
      ) combined
      ORDER BY created_at DESC
      OFFSET @${offsetParamIdx} ROWS
      FETCH NEXT @${limitParamIdx} ROWS ONLY
    `;
    
    const items = await AppDataSource.query(dataQuery, [...params, offset, limit]);
    
    return res.json({
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: offset + limit < total
      }
    });
  } catch (err) {
    console.error('[INTEGRATION] List applications failed:', err);
    return res.status(500).json({ error: 'list_applications_failed' });
  }
});

// GET /integrations/applications/:id/details
router.get('/applications/:id/details', requireApiKey(['applications:read']), logApiKeyRequest, async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(id, 'id, user_id, product_id, status, created_at');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const appRows = [result.app];
    const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';
    const sectionsTable = result.isAgentApplication ? 'agent_application_section_answers' : 'application_section_answers';
    const documentsTable = result.isAgentApplication ? 'agent_application_documents' : 'application_documents';
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Get user_id from application for KYC queries
    const userId = result.app.user_id;
    
    const [answers, sections, documents, kycSession, identities, comparisons, addresses, employmentDetails, contactDetails] = await Promise.all([
      AppDataSource.query(`SELECT field_key, field_value FROM ${answersTable} WHERE application_id=@0`, [id]),
      AppDataSource.query(`SELECT section_key, section_data FROM ${sectionsTable} WHERE application_id=@0`, [id]),
      AppDataSource.query(`SELECT id, doc_key, file_path, mime_type, size_bytes, created_at FROM ${documentsTable} WHERE application_id=@0`, [id]),
      userId ? AppDataSource.query('SELECT TOP 1 id, status, notes, created_at FROM kyc_sessions WHERE user_id=@0 ORDER BY created_at DESC', [userId]) : Promise.resolve([]),
      userId ? AppDataSource.query('SELECT TOP 1 last_name AS surname, first_name AS first_names, middle_name, title, id_type, id_number, date_of_birth AS dob, sex AS gender, nationality AS country, place_of_birth, country_of_birth, residence_status, qualification_level, has_multiple_citizenships, is_us_citizen, has_foreign_tax_obligations, compliance_details, passport_issue_date, passport_expiry_date, passport_issue_place, passport_issue_country, verification_source, verified_at, verified_by_agent_id, confidence_score, marital_status, married_in_community_of_property, spouse_first_name, spouse_last_name, spouse_id_number, spouse_date_of_birth, kyc_session_id, created_at, updated_at FROM identities WHERE user_id=@0 ORDER BY id DESC', [userId]) : Promise.resolve([]),
      userId ? AppDataSource.query('SELECT compared_to, similarity, threshold, passed FROM selfie_comparisons WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id=@0) ORDER BY id DESC', [userId]) : Promise.resolve([]),
      userId ? AppDataSource.query('SELECT * FROM addresses WHERE user_id=@0 ORDER BY is_primary DESC, created_at DESC', [userId]) : Promise.resolve([]),
      userId ? AppDataSource.query('SELECT TOP 1 * FROM employment_details WHERE user_id=@0 ORDER BY created_at DESC', [userId]) : Promise.resolve([]),
      userId ? AppDataSource.query('SELECT TOP 1 mobile_country_code, mobile_number, email, allow_email, allow_sms, allow_phone, allow_direct_mail, created_at, updated_at FROM contact_details WHERE user_id=@0', [userId]) : Promise.resolve([]),
    ]);

    // Parse section_data JSON strings into objects
    const parsedSections = sections.map((section: any) => {
      try {
        return {
          section_key: section.section_key,
          section_data: section.section_data ? JSON.parse(section.section_data) : null,
        };
      } catch (err) {
        // If JSON parsing fails, return as-is (shouldn't happen in normal operation)
        return section;
      }
    });

    const details = {
      application: appRows[0],
      answers: transformAnswers(answers),
      sections: parsedSections,
      documents,
      kyc: {
        session: kycSession[0] || null,
        identity: identities[0] || null,
        comparisons,
      },
      addresses: addresses || [],
      employment: employmentDetails[0] || null,
      contact: contactDetails[0] || null,
      snapshot: null,
    };
    return res.json(details);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'integration_details_failed' });
  }
});

/**
 * POST /integrations/applications/:id/offer
 * Create or update a loan offer (third-party integration)
 */
router.post(
	'/applications/:id/offer',
	requireApiKey(['applications:write']),
	logApiKeyRequest,
	rateLimit({ windowMs: 15 * 60 * 1000, max: 100, message: 'Too many requests, please try again later.' }),
	async (req: Request, res: Response) => {
		try {
			const applicationId = Number(req.params.id);
			if (isNaN(applicationId) || applicationId <= 0) {
				return res.status(400).json({ error: 'invalid_id' });
			}
			
			// Validate offer data
			const offerSchema = z.object({
				approved_amount: z.number().positive(),
				interest_rate: z.number().min(0).max(100),
				loan_term_months: z.number().int().positive(),
				expires_at: z.string().datetime(),
			});
			
			const parsed = offerSchema.safeParse(req.body);
			if (!parsed.success) {
				return res.status(400).json({ error: 'validation_failed', issues: parsed.error.issues });
			}
			
			const { approved_amount, interest_rate, loan_term_months, expires_at } = parsed.data;
			
			// Additional validation for business rules
			if (approved_amount <= 0 || interest_rate < 0 || loan_term_months <= 0) {
				return res.status(400).json({ 
					error: 'invalid_offer_data',
					message: 'Offer must have positive amount, non-negative rate, and positive term'
				});
			}
			
			// Validate expiry is in future
			const expiryDate = new Date(expires_at);
			if (expiryDate <= new Date()) {
				return res.status(400).json({
					error: 'invalid_expiry',
					message: 'Offer expiry date must be in the future'
				});
			}
			
			// Calculate monthly payment
			const { calculateMonthlyPayment } = await import('../services/loanCalculations');
			const monthly_payment = calculateMonthlyPayment(approved_amount, interest_rate, loan_term_months);
			
			// Check application exists
			const { applications: QApplications } = await import('../queries');
			const app = await QApplications.getApplicationById(applicationId);
			if (!app || app.length === 0) {
				return res.status(404).json({ error: 'application_not_found' });
			}
			
			// Save offer
			await QApplications.saveOfferToApplication(applicationId, {
				approved_amount,
				interest_rate,
				loan_term_months,
				monthly_payment,
				expires_at,
			});
			
			// Update status to OFFERED (assuming regular application)
			await QApplications.updateApplicationStatus(applicationId, 'OFFERED', false);
			
			return res.json({
				success: true,
				application_id: applicationId,
				offer: {
					approved_amount,
					interest_rate,
					loan_term_months,
					monthly_payment,
					expires_at,
				},
			});
		} catch (err: any) {
			console.error('[INTEGRATION] Create offer failed:', err);
			return res.status(500).json({ error: 'offer_creation_failed', message: err.message });
		}
	}
);

/**
 * PUT /integrations/applications/:id/status
 * Update application status (third-party integration)
 */
router.put(
	'/applications/:id/status',
	requireApiKey(['applications:write']),
	logApiKeyRequest,
	rateLimit({ windowMs: 15 * 60 * 1000, max: 100, message: 'Too many requests, please try again later.' }),
	async (req: Request, res: Response) => {
		try {
			const applicationId = Number(req.params.id);
			if (isNaN(applicationId) || applicationId <= 0) {
				return res.status(400).json({ error: 'invalid_id' });
			}
			
			// Validate status
			const statusSchema = z.object({
				status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'OFFERED', 'ACCEPTED', 'DECLINED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION']),
			});
			
			const parsed = statusSchema.safeParse(req.body);
			if (!parsed.success) {
				return res.status(400).json({ error: 'validation_failed', issues: parsed.error.issues });
			}
			
			const { status } = parsed.data;
			
			// Check application exists
			const { applications: QApplications } = await import('../queries');
			const app = await QApplications.getApplicationById(applicationId);
			if (!app || app.length === 0) {
				return res.status(404).json({ error: 'application_not_found' });
			}
			
			// Update status (assuming regular application)
			await QApplications.updateApplicationStatus(applicationId, status, false);
			
			return res.json({
				success: true,
				application_id: applicationId,
				status,
			});
		} catch (err: any) {
			console.error('[INTEGRATION] Update status failed:', err);
			return res.status(500).json({ error: 'status_update_failed', message: err.message });
		}
	}
);

/**
 * GET /integrations/applications/:id/offer
 * Get offer details (third-party integration)
 */
router.get(
	'/applications/:id/offer',
	requireApiKey(['applications:read']),
	logApiKeyRequest,
	rateLimit({ windowMs: 15 * 60 * 1000, max: 200, message: 'Too many requests, please try again later.' }),
	async (req: Request, res: Response) => {
		try {
			const applicationId = Number(req.params.id);
			if (isNaN(applicationId) || applicationId <= 0) {
				return res.status(400).json({ error: 'invalid_id' });
			}
			
			// Check application exists
			const { applications: QApplications } = await import('../queries');
			const app = await QApplications.getApplicationById(applicationId);
			if (!app || app.length === 0) {
				return res.status(404).json({ error: 'application_not_found' });
			}
			
			// Get offer
			const offer = await QApplications.getOfferFromApplication(applicationId);
			if (!offer || !offer.approved_amount) {
				return res.status(404).json({ error: 'offer_not_found' });
			}
			
			return res.json({ offer });
		} catch (err: any) {
			console.error('[INTEGRATION] Get offer failed:', err);
			return res.status(500).json({ error: 'get_offer_failed', message: err.message });
		}
	}
);

/**
 * GET /integrations/applications/:id/income-verification
 * Get income verification summary for an application (third-party integration)
 * Returns the most recent verification record with summary data only
 */
router.get(
	'/applications/:id/income-verification',
	requireApiKey(['applications:read']),
	logApiKeyRequest,
	async (req: Request, res: Response) => {
		try {
			const applicationId = Number(req.params.id);
			if (isNaN(applicationId) || applicationId <= 0) {
				return res.status(400).json({ error: 'invalid_id' });
			}

			// Verify application exists
			const { lookupApplication } = await import('../utils/applicationLookup');
			const result = await lookupApplication(applicationId, 'id, status');
			if (!result) {
				return res.status(404).json({ error: 'application_not_found' });
			}

			// Get most recent verification for this application
			const { incomeVerifications: QIncomeVerifications } = await import('../queries');
			const verifications = await QIncomeVerifications.getByApplicationId(applicationId);
			
			if (!verifications || verifications.length === 0 || !verifications[0]) {
				return res.status(404).json({ 
					error: 'no_verification_found',
					message: 'No income verification found for this application'
				});
			}

			const verification = verifications[0];

			// Parse monthly_credits from JSON string
			let monthlyCredits: any[] = [];
			if (verification.monthly_credits) {
				try {
					monthlyCredits = JSON.parse(verification.monthly_credits);
				} catch (err) {
					console.error('[INTEGRATIONS] Failed to parse monthly_credits:', err);
				}
			}

			// Parse flags from JSON string
			let flags: string[] = [];
			if (verification.flags) {
				try {
					flags = JSON.parse(verification.flags);
				} catch (err) {
					console.error('[INTEGRATIONS] Failed to parse flags:', err);
				}
			}

			// Return summary data with calculation breakdown
			return res.json({
				id: verification.id,
				application_id: verification.application_id,
				status: verification.status,
				income_type: verification.income_type,
				declared_income: verification.declared_income ? parseFloat(verification.declared_income) : null,
				extracted_average: verification.extracted_average ? parseFloat(verification.extracted_average) : null,
				variance_percent: verification.variance_percent ? parseFloat(verification.variance_percent) : null,
				detected_bank: verification.detected_bank,
				name_match_status: verification.name_match_status,
				declared_name: verification.declared_name,
				extracted_name: verification.extracted_name,
				flags: flags,
				monthly_credits: monthlyCredits,
				reviewed_at: verification.reviewed_at,
				created_at: verification.created_at,
				updated_at: verification.updated_at
			});

		} catch (err: any) {
			console.error('[INTEGRATIONS] Failed to get income verification:', err);
			return res.status(500).json({ error: 'server_error' });
		}
	}
);

export default router;

// POST /integrations/applications/:id/edit-answers { edits: [{ key, value }], reason }
router.post('/applications/:id/edit-answers', requireApiKey(['applications:edit']), logApiKeyRequest, validateEditAnswersRequest, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_request' });
    const body = req.body as { edits: Array<{ key: string; value: unknown }>; reason?: string };
    if (!body?.edits || !Array.isArray(body.edits) || body.edits.length === 0) return res.status(400).json({ error: 'invalid_body' });
    
    // Check if this is a regular application or agent application
    const isAgentApp = await AppDataSource.query('SELECT TOP 1 1 FROM agent_applications WHERE id=@0', [id]);
    const isRegularApp = await AppDataSource.query('SELECT TOP 1 1 FROM applications WHERE id=@0', [id]);
    
    if (!isAgentApp.length && !isRegularApp.length) {
      return res.status(404).json({ error: 'application_not_found', message: 'Application does not exist' });
    }
    
    const isAgent = isAgentApp.length > 0;
    const answersTable = isAgent ? 'agent_application_answers' : 'application_answers';
    
    // Import audit service
    const { audit } = await import('../services/audit');

    for (const e of body.edits) {
      const prev = await AppDataSource.query(`SELECT TOP 1 field_value FROM ${answersTable} WHERE application_id=@0 AND field_key=@1`, [id, e.key]);

      // Log the edit in audit trail
      await audit({
        actorId: String((req as any).apiKey?.id || 'api'),
        action: 'application.answer.edited',
        resourceType: isAgent ? 'agent_application' : 'application',
        resourceId: String(id),
        applicationId: String(id),
        ip: (req as any).clientIp || req.ip,
        meta: {
          fieldKey: e.key,
          oldValue: prev[0]?.field_value ?? null,
          newValue: e.value,
          reason: body.reason,
          apiKeyName: (req as any).apiKey?.name,
          applicationType: isAgent ? 'agent' : 'regular',
        },
      });

      const exists = await AppDataSource.query(`SELECT TOP 1 1 FROM ${answersTable} WHERE application_id=@0 AND field_key=@1`, [id, e.key]);
      const val = String(typeof e.value === 'string' ? e.value : JSON.stringify(e.value));
      if (exists && exists.length) {
        await AppDataSource.query(
          `UPDATE ${answersTable} SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1`,
          [id, e.key, val]
        );
      } else {
        await AppDataSource.query(
          `INSERT INTO ${answersTable} (application_id, field_key, field_value) VALUES (@0, @1, @2)`,
          [id, e.key, val]
        );
      }
    }
    return res.json({
      success: true,
      answersUpdated: body.edits.length,
      fieldsUpdated: body.edits.map(e => e.key),
      applicationType: isAgent ? 'agent_application' : 'application',
      message: `Successfully updated ${body.edits.length} answer(s) via API integration`
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'integration_edit_answers_failed' });
  }
});

// POST /integrations/applications/:id/edit-section { sectionKey, json, reason }
router.post('/applications/:id/edit-section', requireApiKey(['applications:edit']), logApiKeyRequest, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_request' });
    const { sectionKey, json, reason } = req.body || {};
    if (!sectionKey || json === undefined) return res.status(400).json({ error: 'invalid_body' });
    
    // Check if this is a regular application or agent application
    const isAgentApp = await AppDataSource.query('SELECT TOP 1 1 FROM agent_applications WHERE id=@0', [id]);
    const isRegularApp = await AppDataSource.query('SELECT TOP 1 1 FROM applications WHERE id=@0', [id]);
    
    if (!isAgentApp.length && !isRegularApp.length) {
      return res.status(404).json({ error: 'application_not_found', message: 'Application does not exist' });
    }
    
    const isAgent = isAgentApp.length > 0;
    const sectionTable = isAgent ? 'agent_application_section_answers' : 'application_section_answers';
    
    const prev = await AppDataSource.query(`SELECT TOP 1 section_data FROM ${sectionTable} WHERE application_id=@0 AND section_key=@1`, [id, sectionKey]);

    // Import audit service and log the section edit
    const { audit } = await import('../services/audit');
    await audit({
      actorId: String((req as any).apiKey?.id || 'api'),
      action: 'application.section.edited',
      resourceType: isAgent ? 'agent_application' : 'application',
      resourceId: String(id),
      applicationId: String(id),
      ip: (req as any).clientIp || req.ip,
      meta: {
        sectionKey,
        oldValue: prev[0]?.section_data ?? null,
        newValue: json,
        reason,
        apiKeyName: (req as any).apiKey?.name,
        applicationType: isAgent ? 'agent' : 'regular',
      },
    });

    const secExists = await AppDataSource.query(`SELECT TOP 1 1 FROM ${sectionTable} WHERE application_id=@0 AND section_key=@1`, [id, sectionKey]);
    const secVal = JSON.stringify(json);
    if (secExists && secExists.length) {
      await AppDataSource.query(
        `UPDATE ${sectionTable} SET section_data=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND section_key=@1`,
        [id, sectionKey, secVal]
      );
    } else {
      await AppDataSource.query(
        `INSERT INTO ${sectionTable} (application_id, section_key, section_data) VALUES (@0, @1, @2)`,
        [id, sectionKey, secVal]
      );
    }
    return res.json({ 
      ok: true, 
      sectionKey,
      applicationType: isAgent ? 'agent_application' : 'application'
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'integration_edit_section_failed' });
  }
});

// PATCH /integrations/applications/:id/status - Update application status
router.patch('/applications/:id/status', requireApiKey(['applications:write']), logApiKeyRequest, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_request' });
    
    const bodySchema = z.object({
      status: z.enum([
        'DRAFT', 
        'SUBMITTED', 
        'UNDER_REVIEW', 
        'APPROVED', 
        'REJECTED', 
        'OFFERED', 
        'ACCEPTED', 
        'DECLINED',
        'REFERRED',
        'PENDING_DOCUMENTS',
        'COMPLETED',
        'CANCELLED'
      ]),
      reason: z.string().optional(),
      notes: z.string().optional()
    });
    
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
    }
    
    const { status, reason, notes } = parsed.data;
    
    // Check if application exists
    const { lookupApplication, getApplicationTableName } = await import('../utils/applicationLookup');
    const result = await lookupApplication(id, 'id, status, product_id');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const app = result.app;
    const isAgentApp = result.isAgentApplication;
    const tableName = isAgentApp ? 'agent_applications' : 'applications';
    const answersTable = isAgentApp ? 'agent_application_answers' : 'application_answers';
    
    const oldStatus = app.status;
    
    // Update status
    await AppDataSource.query(
      `UPDATE ${tableName} SET status=@1, updated_at=GETUTCDATE() WHERE id=@0`,
      [id, status]
    );
    
    // Update status in answers for visibility (use correct table based on application type)
    const statusValue = JSON.stringify(status);
    const existingAnswer = await AppDataSource.query(
      `SELECT TOP 1 1 FROM ${answersTable} WHERE application_id=@0 AND field_key=@1`,
      [id, 'app.status']
    );
    
    if (existingAnswer && existingAnswer.length) {
      await AppDataSource.query(
        `UPDATE ${answersTable} SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1`,
        [id, 'app.status', statusValue]
      );
    } else {
      await AppDataSource.query(
        `INSERT INTO ${answersTable} (application_id, field_key, field_value) VALUES (@0, @1, @2)`,
        [id, 'app.status', statusValue]
      );
    }
    
    // Log the status change in audit trail
    const { audit } = await import('../services/audit');
    await audit({
      actorId: String((req as any).apiKey?.id || 'integration_api'),
      action: 'application.status.updated',
      resourceType: 'application',
      resourceId: String(id),
      applicationId: String(id),
      ip: (req as any).clientIp || req.ip,
      meta: {
        oldStatus,
        newStatus: status,
        reason: reason || notes,
        apiKeyName: (req as any).apiKey?.name,
        isAgentApplication: isAgentApp,
      },
    });
    
    return res.json({ 
      ok: true, 
      application_id: id,
      status,
      old_status: oldStatus,
      message: `Application ${id} status updated from ${oldStatus} to ${status}`
    });
  } catch (err) {
    console.error('[INTEGRATION] Update status failed:', err);
    return res.status(500).json({ error: 'update_status_failed' });
  }
});

// GET /integrations/users/:userId - Get user profile and KYC data
router.get('/users/:userId', requireApiKey(['users:read']), logApiKeyRequest, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = req.params.userId;
    
    // Get user data
    const [user] = await AppDataSource.query(
      'SELECT TOP 1 id, email, cell_phone, kyc_status, kyc_passed_at, kyc_valid_until, created_at FROM users WHERE id=@0',
      [userId]
    );
    
    if (!user) return res.status(404).json({ error: 'user_not_found' });
    
    // Get normalized KYC data from structured tables
    const [identity] = await AppDataSource.query(
      'SELECT TOP 1 * FROM identities WHERE user_id=@0 ORDER BY created_at DESC',
      [userId]
    );
    
    const [contact] = await AppDataSource.query(
      'SELECT TOP 1 * FROM contact_details WHERE user_id=@0 ORDER BY created_at DESC',
      [userId]
    );
    
    const [address] = await AppDataSource.query(
      'SELECT TOP 1 * FROM addresses WHERE user_id=@0 AND address_type=@1 ORDER BY created_at DESC',
      [userId, 'residential']
    );
    
    return res.json({
      id: user.id,
      email: user.email,
      cellPhone: user.cell_phone,
      kycStatus: user.kyc_status,
      kycPassedAt: user.kyc_passed_at,
      kycValidUntil: user.kyc_valid_until,
      createdAt: user.created_at,
      kyc: {
        identity: identity || null,
        contact: contact || null,
        address: address || null,
      }
    });
  } catch (err) {
    console.error('[INTEGRATION] Get user failed:', err);
    return res.status(500).json({ error: 'get_user_failed' });
  }
});

// POST /integrations/applications - Create a new application
router.post('/applications', requireApiKey(['applications:write']), logApiKeyRequest, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const bodySchema = z.object({
      user_email: z.string().email(),
      product_id: z.number(),
      answers: z.record(z.string(), z.unknown()).optional(),
      sections: z.record(z.string(), z.unknown()).optional()
    });
    
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
    }
    
    const { user_email, product_id, answers, sections } = parsed.data;
    
    // Find or create user
    let [user] = await AppDataSource.query('SELECT TOP 1 id FROM users WHERE email=@0', [user_email]);
    
    if (!user) {
      return res.status(400).json({ 
        error: 'user_not_found', 
        message: 'User must be created first. Use the registration endpoint or admin panel.' 
      });
    }
    
    const userId = user.id;
    
    // Verify product exists
    const [product] = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE id=@0', [product_id]);
    if (!product) {
      return res.status(404).json({ error: 'product_not_found' });
    }
    
    // Get the active form definition for this product
    const [formDef] = await AppDataSource.query(
      'SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND is_active=1 ORDER BY created_at DESC',
      [product_id]
    );
    
    if (!formDef) {
      return res.status(400).json({ error: 'no_active_form_definition' });
    }
    
    // Create application
    const [result] = await AppDataSource.query(
      'INSERT INTO applications (user_id, product_id, form_definition_id, status) OUTPUT INSERTED.id VALUES (@0, @1, @2, @3)',
      [userId, product_id, formDef.id, 'DRAFT']
    );
    
    const applicationId = result.id;
    
    // Insert answers if provided
    if (answers && Object.keys(answers).length > 0) {
      for (const [key, value] of Object.entries(answers)) {
        await AppDataSource.query(
          'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
          [applicationId, key, JSON.stringify(value)]
        );
      }
    }
    
    // Insert sections if provided
    if (sections && Object.keys(sections).length > 0) {
      for (const [key, value] of Object.entries(sections)) {
        await AppDataSource.query(
          'INSERT INTO application_section_answers (application_id, section_key, section_data) VALUES (@0, @1, @2)',
          [applicationId, key, JSON.stringify(value)]
        );
      }
    }
    
    return res.status(201).json({
      application_id: applicationId,
      user_id: userId,
      product_id,
      status: 'DRAFT',
      created_at: new Date().toISOString()
    });
  } catch (err) {
    console.error('[INTEGRATION] Create application failed:', err);
    return res.status(500).json({ error: 'create_application_failed' });
  }
});

// GET /integrations/applications/:id/documents - List documents
router.get('/applications/:id/documents', requireApiKey(['documents:read']), logApiKeyRequest, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const id = Number(req.params.id);
    
    // Check if this application exists (in either applications or agent_applications)
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(id, 'id');
    
    if (!result) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // Use correct documents table based on application type
    const docsTable = result.isAgentApplication ? 'agent_application_documents' : 'application_documents';
    const documents = await AppDataSource.query(
      `SELECT id, doc_key, mime_type, size_bytes, created_at FROM ${docsTable} WHERE application_id=@0 ORDER BY created_at DESC`,
      [id]
    );
    
    return res.json({ 
      documents,
      application_type: result.isAgentApplication ? 'agent' : 'regular'
    });
  } catch (err) {
    console.error('[INTEGRATION] List documents failed:', err);
    return res.status(500).json({ error: 'list_documents_failed' });
  }
});

// GET /integrations/applications/:id/documents/:docId/download - Direct download (with streaming)
router.get(
  '/applications/:id/documents/:docId/download',
  requireApiKey(['documents:read', 'applications:read']),
  logApiKeyRequest,
  documentDownloadLimiter,
  async (req, res) => {
    const appId = Number(req.params.id);
    const docId = Number(req.params.docId);
    const apiKeyId = (req as any).apiKeyId;

    try {
      // Verify input
      if (!appId || !docId) {
        return res.status(400).json({ error: 'invalid_parameters' });
      }

      if (!AppDataSource.isInitialized) await AppDataSource.initialize();

      // Check if application exists (in either applications or agent_applications)
      const { lookupApplication } = await import('../utils/applicationLookup');
      const result = await lookupApplication(appId, 'id');
      
      if (!result) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      // Use correct document type based on application type
      const documentType = result.isAgentApplication ? 'agent_application_document' : 'application_document';
      const document = await getDocument(documentType, docId, undefined, true);
      
      if (!document) {
        await logDocumentAccessFailure(req, documentType, docId, 'api_key', 'not_found');
        return res.status(404).json({ error: 'document_not_found' });
      }

      // Verify document belongs to application
      if (Number((document as any).applicationId) !== appId) {
        await logDocumentAccessFailure(req, documentType, docId, 'api_key', 'forbidden');
        return res.status(403).json({ error: 'document_wrong_application' });
      }

      // Log successful access
      const logData: any = {
        documentType,
        documentId: docId,
        apiKeyId,
        accessMethod: 'api_key',
        status: 'success',
        disposition: 'attachment',
      };
      if (req.ip) logData.ipAddress = req.ip;
      const ua = req.headers['user-agent'];
      if (ua) logData.userAgent = ua;
      await logDocumentAccess(logData).catch(console.error);

      // Stream with security headers
      const filename = await getDocumentFilename(documentType, docId);
      const streamOpts: any = { disposition: 'attachment' };
      if (filename) streamOpts.filename = filename;
      await streamDocument(document, res, streamOpts);
    } catch (error: any) {
      console.error('[INTEGRATION] Document download failed:', error);
      await logDocumentAccessFailure(req, 'application_document', docId, 'api_key', 'error', error.message).catch(console.error);
      
      if (!res.headersSent) {
        return res.status(500).json({ error: 'download_failed', message: error.message });
      }
    }
  }
);

// POST /integrations/applications/:id/documents/:docId/link - Generate signed URL
router.post(
  '/applications/:id/documents/:docId/link',
  requireApiKey(['documents:read', 'applications:read']),
  logApiKeyRequest,
  documentDownloadLimiter,
  async (req, res) => {
    const appId = Number(req.params.id);
    const docId = Number(req.params.docId);
    const apiKeyId = (req as any).apiKeyId;

    try {
      // Verify input
      if (!appId || !docId) {
        return res.status(400).json({ error: 'invalid_parameters' });
      }

      if (!AppDataSource.isInitialized) await AppDataSource.initialize();

      // Check if application exists (in either applications or agent_applications)
      const { lookupApplication } = await import('../utils/applicationLookup');
      const result = await lookupApplication(appId, 'id');
      
      if (!result) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      // Use correct documents table based on application type
      const docsTable = result.isAgentApplication ? 'agent_application_documents' : 'application_documents';
      const documentType = result.isAgentApplication ? 'agent_application_document' : 'application_document';
      
      // Verify document exists and belongs to application
      const doc = await AppDataSource.query(
        `SELECT id, application_id FROM ${docsTable} WHERE id=@0`,
        [docId]
      );

      if (!doc.length) {
        return res.status(404).json({ error: 'document_not_found' });
      }

      if (Number(doc[0].application_id) !== appId) {
        return res.status(403).json({ error: 'document_wrong_application' });
      }

      // Generate signed URL (10 min expiry)
      const filename = await getDocumentFilename(documentType, docId);
      const signedUrlOpts: any = {
        ttlSec: 600,
        disposition: 'attachment',
        apiKeyId,
      };
      if (filename !== undefined && filename !== null) {
        signedUrlOpts.filename = filename;
      }
      const { url, expiresAt } = generateSignedUrl(documentType, docId, signedUrlOpts);

      return res.json({
        download_url: url,
        expires_at: expiresAt.toISOString(),
        valid_for_seconds: 600,
      });
    } catch (error: any) {
      console.error('[INTEGRATION] Link generation failed:', error);
      return res.status(500).json({ error: 'link_generation_failed', message: error.message });
    }
  }
);

// POST /integrations/users/:userId/kyc/certificate/link - Generate signed URL for KYC certificate
router.post(
  '/users/:userId/kyc/certificate/link',
  requireApiKey(['users:read']),
  logApiKeyRequest,
  documentDownloadLimiter,
  async (req, res) => {
    const userId = req.params.userId;
    const apiKeyId = (req as any).apiKeyId;

    try {
      if (!userId) {
        return res.status(400).json({ error: 'invalid_parameters' });
      }

      if (!AppDataSource.isInitialized) await AppDataSource.initialize();

      // Import query function
      const { kycDocuments: QKycDocuments } = await import('../queries');

      // Check if user exists and has a certificate
      const certificates = await QKycDocuments.getUserKycCertificate(userId);
      
      if (!certificates || certificates.length === 0) {
        return res.status(404).json({ 
          error: 'certificate_not_found',
          message: 'User has no KYC certificate. KYC verification may not be complete or certificate not generated.'
        });
      }

      const certificate = certificates[0];
      const certificateId = certificate.id;

      // Generate signed URL (10 min expiry)
      const filename = certificate.file_name || `KYC_Certificate_User_${userId}.pdf`;
      const signedUrlOpts: any = {
        ttlSec: 600,
        disposition: 'attachment',
        apiKeyId,
        filename
      };
      
      const { url, expiresAt } = generateSignedUrl('kyc_document', certificateId, signedUrlOpts);

      // Log access
      const { logDocumentAccess } = await import('../services/documentAuditLog');
      await logDocumentAccess({
        documentType: 'kyc_document',
        documentId: certificateId,
        apiKeyId,
        accessMethod: 'api_key',
        status: 'success',
        disposition: 'attachment',
        ...(req.ip && { ipAddress: req.ip }),
        ...(req.headers['user-agent'] && { userAgent: req.headers['user-agent'] })
      }).catch(console.error);

      return res.json({
        download_url: url,
        expires_at: expiresAt.toISOString(),
        valid_for_seconds: 600,
        certificate: {
          id: certificateId,
          filename: filename,
          mime_type: certificate.mime_type,
          size_bytes: certificate.size_bytes,
          created_at: certificate.created_at
        }
      });
    } catch (error: any) {
      console.error('[INTEGRATION] KYC certificate link generation failed:', error);
      return res.status(500).json({ 
        error: 'link_generation_failed', 
        message: error.message 
      });
    }
  }
);

// GET /integrations/applications/export/csv - Export applications to CSV
// Requires scope: integration:applications:read
router.get('/applications/export/csv', requireApiKey, logApiKeyRequest, requireIntegrationScopeOrRole('integration:applications:read', ['admin']), async (req: Request, res: Response) => {
  try {
    // Optional filter by product
    const productKey = req.query.product as string | undefined;

    // Fetch applications with answers
    const { applications, columns, productName } = await fetchAllApplicationsForExport(productKey);

    if (applications.length === 0) {
      return res.status(404).json({ 
        error: 'no_applications_found',
        message: productKey 
          ? `No applications found for product: ${productKey}`
          : 'No applications found'
      });
    }

    // Generate CSV
    const csv = applicationsToCSV(applications, columns);

    // Set headers for CSV download
    const timestamp = new Date().toISOString().split('T')[0];
    const filename = productKey 
      ? `${productKey}_applications_${timestamp}.csv`
      : `applications_${timestamp}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Product-Name', productName);
    res.setHeader('X-Total-Records', applications.length.toString());

    return res.send(csv);
  } catch (err) {
    console.error('[INTEGRATION] CSV export failed:', err);
    return res.status(500).json({ error: 'export_failed' });
  }
});


