import { Router, type Router as ExpressRouter, type Request, type Response } from 'express';
import { parseIncomeSources } from '../services/employmentService';
import { z } from 'zod';
import { requireIntegrationScopeOrRole } from '../middleware/auth';
import { requireApiKey } from '../middleware/apiKey';
import { rateLimit } from '../middleware/rateLimit';
import { validateAnswersAgainstSchema, validateEditAnswersRequest } from '../middleware/formSchemaValidator';
import { logApiKeyRequest } from '../services/apiKeyLogger';
import { fetchAllApplicationsForExport, applicationsToCSV } from '../services/csvExport';
import { transformAnswers, backfillAnswersFromSchema } from '../services/answerTransformer';
import { getDocument, streamDocument, generateSignedUrl, getDocumentFilename } from '../services/documentDownloadService';
import { logDocumentAccess, logDocumentAccessFailure } from '../services/documentAuditLog';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { WorkflowTransitionError } from '../services/workflowIntegration';
import { getOrInitWorkflowInstance } from '../services/workflow';

function handleStatusTransitionError(err: unknown, res: Response): boolean {
  if (err instanceof WorkflowTransitionError) {
    res.status(400).json({
      error: 'invalid_workflow_transition',
      message: err.message,
      current_state: err.currentState,
      requested_status: err.targetStatus,
      valid_next_states: err.validNextStates,
    });
    return true;
  }
  return false;
}

/**
 * Status values that represent credit decisions — transitioning to these
 * requires the applications:approve scope in addition to applications:write.
 */
const CREDIT_DECISION_STATUSES = new Set(['APPROVED', 'CREDIT_DECLINED', 'REFERRED']);

/**
 * Return true if the request's API key holds the applications:approve scope.
 * The scope check is done inline (requireApiKey already validated applications:write).
 */
function hasApproveScope(req: Request): boolean {
  return ((req as any).apiKey?.scopes ?? []).includes('applications:approve');
}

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
    // Parse query parameters
    const status = req.query.status as string | undefined;
    const productId = req.query.product_id ? Number(req.query.product_id) : undefined;
    const productKey = req.query.product_key as string | undefined;
    const userEmail = req.query.user_email as string | undefined;
    const dateFrom = req.query.date_from as string | undefined;
    const dateTo = req.query.date_to as string | undefined;
    const incomeVerificationRaw = req.query.income_verification as string | undefined;
    const incomeVerification = incomeVerificationRaw === 'complete' || incomeVerificationRaw === 'pending' ? incomeVerificationRaw : undefined;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    
    const offset = (page - 1) * limit;
    
    const { applications: QApplications } = await import('../queries');
    
    // Build params object conditionally for exactOptionalPropertyTypes
    const params: { offset: number; limit: number; status?: string; productId?: number; productKey?: string; userEmail?: string; dateFrom?: string; dateTo?: string; incomeVerification?: 'complete' | 'pending' } = { offset, limit };
    if (status) params.status = status;
    if (productId) params.productId = productId;
    if (productKey) params.productKey = productKey;
    if (userEmail) params.userEmail = userEmail;
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    if (incomeVerification) params.incomeVerification = incomeVerification;
    
    const result = await QApplications.listApplicationsForIntegration(params);

    // income_verification_flags is stored as a JSON string; expose it as an array to consumers
    const items = result.items.map((item: any) => {
      if (item.income_verification_flags == null) return item;
      try {
        return { ...item, income_verification_flags: JSON.parse(item.income_verification_flags) };
      } catch {
        return item;
      }
    });
    
    return res.json({
      items,
      pagination: {
        page,
        limit,
        total: result.total,
        totalPages: Math.ceil(result.total / limit),
        hasMore: offset + limit < result.total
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
    const { getApplicationForIntegrationDetails, getApplicationDetailsForIntegration } = await import('../queries/applications');
    const result = await getApplicationForIntegrationDetails(id);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    
    const detailsData = await getApplicationDetailsForIntegration(id);

    // Backfill missing form fields with defaults so the response always
    // contains every field defined in the schema, even unpopulated ones.
    let answersToTransform = detailsData.answers;
    try {
      const { getActiveFormByProductId } = await import('../queries/forms');
      const formRows = await getActiveFormByProductId(result[0]!.product_id);
      if (formRows.length > 0 && formRows[0]?.json_schema) {
        const schema = JSON.parse(formRows[0].json_schema);
        answersToTransform = backfillAnswersFromSchema(detailsData.answers, schema);
      }
    } catch {
      // If schema loading fails, fall back to raw answers (non-fatal)
    }

    // Parse section_data JSON strings into objects
    const parsedSections = detailsData.sections.map((section: any) => {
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

    const agentId = result[0]?.created_by_agent_id ?? null;
    let agent: { name: string | null; phone: string | null; email: string | null; branch: string | null } | null = null;
    if (agentId) {
      const { agentProfiles: QAgentProfiles } = await import('../queries');
      agent = await QAgentProfiles.getAgentDetailsForIntegration(Number(agentId));
    }

    const details = {
      application: result[0],
      answers: transformAnswers(answersToTransform),
      sections: parsedSections,
      documents: detailsData.documents,
      kyc: {
        session: detailsData.kycSession[0] || null,
        identity: detailsData.identity[0] || null,
        comparisons: detailsData.selfieComparisons,
        documents: (detailsData.kycDocuments || []).map((d: any) => ({
          id: d.id,
          doc_key: d.doc_key,
          mime_type: d.mime_type,
          size_bytes: d.size_bytes,
          created_at: d.created_at,
        })),
      },
      addresses: detailsData.addresses || [],
      employment: (() => {
        const raw = detailsData.employment[0] || null;
        if (!raw) return null;
        return {
          ...raw,
          income_sources: parseIncomeSources(raw.income_sources),
        };
      })(),
      contact: detailsData.contact[0] || null,
      agent,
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
				loan_term_months: z.number().int().positive().optional(),
				expires_at: z.string().datetime(),
			});
			
			const parsed = offerSchema.safeParse(req.body);
			if (!parsed.success) {
				return res.status(400).json({ error: 'validation_failed', issues: parsed.error.issues });
			}
			
			const { approved_amount, interest_rate, loan_term_months, expires_at } = parsed.data;
			
			if (approved_amount <= 0 || interest_rate < 0) {
				return res.status(400).json({ 
					error: 'invalid_offer_data',
					message: 'Offer must have positive amount and non-negative rate'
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
			
		const { applications: QApplications } = await import('../queries');
		const { getApplicationWithStatus, getApplicationTypeInfo } = await import('../queries/applications');
		const appResult = await getApplicationWithStatus(applicationId);
		if (!appResult || appResult.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		
		const typeInfo = await getApplicationTypeInfo(applicationId);
		const isAgentApplication = typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT';
		
		const { products: QProducts } = await import('../queries');
		const productKeyRows = await QProducts.getProductKeyById(appResult[0].product_id);
		if (!productKeyRows.length) {
			return res.status(400).json({ error: 'product_not_found' });
		}
		const productKey = productKeyRows[0].key_slug;
		const isOverdraft = productKey === 'overdraft';

		if (!isOverdraft && (!loan_term_months || loan_term_months <= 0)) {
			return res.status(400).json({
				error: 'invalid_offer_data',
				message: 'Offer must have a positive term',
			});
		}

		let monthly_payment: number | undefined;
		if (!isOverdraft && loan_term_months) {
			const { calculateMonthlyPayment } = await import('../services/loanCalculations');
			monthly_payment = calculateMonthlyPayment(approved_amount, interest_rate, loan_term_months);
		}

		await QApplications.saveOfferToApplication(applicationId, {
			approved_amount,
			interest_rate,
			expires_at,
			...(isOverdraft ? {} : { loan_term_months, monthly_payment }),
		});
		
		// Transition to OFFERED using workflow engine
		const { transitionWorkflow } = await import('../services/workflow');
		try {
			const currentStatus = appResult[0].status;
			
			// If in APPROVED, use action to transition to OFFERED
			if (currentStatus === 'APPROVED') {
				await transitionWorkflow({
					productKey,
					applicationId,
					actorId: String((req as any).apiKey?.id || 'integration_api'),
					actorRoles: ['admin'],
					action: 'make_offer',
					isAgentApplication
				});
			} else if (currentStatus !== 'OFFERED') {
				// For other statuses, try direct transition
				await transitionWorkflow({
					productKey,
					applicationId,
					actorId: String((req as any).apiKey?.id || 'integration_api'),
					actorRoles: ['admin'],
					to: 'OFFERED',
					isAgentApplication
				});
			}
			// If already OFFERED, no transition needed
		} catch (transitionErr) {
			console.warn('[INTEGRATION] Workflow transition to OFFERED failed, using direct update:', transitionErr);
			// Fallback to direct update for backward compatibility
			await QApplications.updateApplicationStatus(applicationId, 'OFFERED', false);
		}
			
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
		status: z.string().trim().pipe(z.enum([
			'APPLICATION',
			'DRAFT',
			'SUBMITTED',
			'UNDER_REVIEW',
			'APPROVED',
			'CREDIT_DECLINED',
			'OFFERED',
			'ACCEPTED',
			'OFFER_REJECTED',
			'REFERRED',
			'PENDING_DOCUMENTS',
			'PENDING_INFORMATION',
			'PENDING_CREDIT_APPROVAL',
			'PENDING_CORRECTION',
			'PROCESSING',
			'FULFILLMENT',
			'COMPLETED',
			'CANCELLED'
		])),
		auto_approved: z.boolean().optional().default(false),
	});
			
			const parsed = statusSchema.safeParse(req.body);
			if (!parsed.success) {
				return res.status(400).json({ error: 'validation_failed', issues: parsed.error.issues });
			}
			
			const { status, auto_approved } = parsed.data;

			// Credit-decision statuses require the applications:approve scope
			if (CREDIT_DECISION_STATUSES.has(status) && !hasApproveScope(req)) {
				return res.status(403).json({
					error: 'insufficient_scope',
					requiredScopes: ['applications:write', 'applications:approve'],
					message: `Transitioning to '${status}' requires the applications:approve scope.`,
				});
			}

			// auto_approved only makes sense as part of entering PENDING_CREDIT_APPROVAL
			// (it suppresses the credit-team review email for that transition).
			if (auto_approved && status !== 'PENDING_CREDIT_APPROVAL') {
				return res.status(400).json({
					error: 'invalid_combination',
					message: `auto_approved can only be set when status is 'PENDING_CREDIT_APPROVAL', not '${status}'.`,
				});
			}

			// Declaring auto_approved bypasses the human credit-review notification,
			// so it requires the same scope as an actual credit decision.
			if (auto_approved && !hasApproveScope(req)) {
				return res.status(403).json({
					error: 'insufficient_scope',
					requiredScopes: ['applications:write', 'applications:approve'],
					message: `Setting auto_approved requires the applications:approve scope.`,
				});
			}
			
		// Check application exists and get isAgentApplication flag
		const { getApplicationWithStatus, getApplicationTypeInfo } = await import('../queries/applications');
		const result = await getApplicationWithStatus(applicationId);
		if (!result || result.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		const app = result[0];
		
		// Get application type to determine if agent application
		const typeInfo = await getApplicationTypeInfo(applicationId);
		const isAgentApplication = typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT';
		
		const oldStatus = app.status;
		
		// Get product key for workflow
		const { products: QProducts } = await import('../queries');
		const productKeyRows = await QProducts.getProductKeyById(app.product_id);
		if (!productKeyRows || productKeyRows.length === 0) {
			return res.status(400).json({ error: 'product_not_found' });
		}
		const productKey = productKeyRows[0].key_slug;
			
			// Check if force mode requested
			const force = req.query.force === 'true';
			
			// Log deprecation warning if force mode is used
			if (force) {
				console.warn(
					`[INTEGRATION] DEPRECATION WARNING: Force mode used for application ${applicationId}. ` +
					`This bypasses workflow validation and may cause data inconsistencies. ` +
					`Please update integration to use proper workflow transitions.`
				);
			}
			
			// Use workflow transition helper with correct isAgentApplication flag
			const { transitionApplicationStatus } = await import('../services/workflowIntegration');
			const transitionResult = await transitionApplicationStatus({
				applicationId,
				targetStatus: status,
				actorId: String((req as any).apiKey?.id || 'integration_api'),
				productKey,
				force,
				isAgentApplication,  // FIXED: Now passes correct flag!
				autoApproved: auto_approved
			});
			
			// Log warnings if present
			if (transitionResult.warnings && transitionResult.warnings.length > 0) {
				console.warn('[INTEGRATION] Status transition warnings:', transitionResult.warnings);
			}
			
			return res.json({
				success: true,
				application_id: applicationId,
				status,
				old_status: oldStatus,
				application_type: isAgentApplication ? 'AGENT' : 'USER',
				workflow_instance_id: transitionResult.workflowInstanceId,
				message: transitionResult.message,
				warnings: transitionResult.warnings,
				from_state: transitionResult.fromState,
				to_state: transitionResult.toState,
				auto_approved
			});
		} catch (err: any) {
			console.error('[INTEGRATION] Update status failed:', err);
			if (handleStatusTransitionError(err, res)) return;
			return res.status(500).json({ error: 'status_update_failed', message: err?.message });
		}
	}
);

/**
 * POST /integrations/applications/:id/approve
 * Approve application with loan terms (third-party integration)
 */
router.post(
	'/applications/:id/approve',
	requireApiKey(['applications:write', 'applications:approve']),
	logApiKeyRequest,
	rateLimit({ windowMs: 15 * 60 * 1000, max: 50, message: 'Too many approval requests, please try again later.' }),
	async (req: Request, res: Response) => {
		try {
			const applicationId = Number(req.params.id);
			if (isNaN(applicationId) || applicationId <= 0) {
				return res.status(400).json({ error: 'invalid_id' });
			}
			
			// Validate request body
			const approvalSchema = z.object({
				interest_rate: z.number().min(0).max(100),
				monthly_payment: z.number().positive().optional(),
				approved_amount: z.number().positive().optional(),
				loan_term_months: z.number().int().positive().optional(),
				notes: z.string().optional(),
			});
			
			const parsed = approvalSchema.safeParse(req.body);
			if (!parsed.success) {
				return res.status(400).json({ error: 'invalid_body', issues: parsed.error.issues });
			}
			
			const { interest_rate, monthly_payment, approved_amount, loan_term_months, notes } = parsed.data;
			
		// Check application exists
		const { getApplicationForOffer, getApplicationTypeInfo, saveOfferToApplication, updateApplicationStatus } = await import('../queries/applications');
		const { applications: QApplications } = await import('../queries');
		const result = await getApplicationForOffer(applicationId);
		if (!result || result.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		
		const app = result[0];
		
		// Get application type to determine if agent application
		const typeInfo = await getApplicationTypeInfo(applicationId);
		const isAgentApplication = typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT';
			
			// Get user email for notifications
			const { users: QUsers } = await import('../queries');
			const userRows = await QUsers.getUserById(app.user_id);
			const userEmail = userRows.length > 0 ? userRows[0].email : null;
			
			// Get product details
			const { products: QProducts } = await import('../queries');
			const productKeyRows = await QProducts.getProductKeyById(app.product_id);
			const productKey = productKeyRows.length > 0 ? productKeyRows[0].key_slug : 'personal_loan';
			const productRows = await QProducts.getProductByKey(productKey);
			const productName = productRows.length > 0 ? productRows[0].name : 'Personal Loan';
			const isOverdraft = productKey === 'overdraft';

			if (!isOverdraft && (monthly_payment == null || monthly_payment <= 0)) {
				return res.status(400).json({
					error: 'invalid_body',
					message: 'monthly_payment is required for this product',
				});
			}

			// Save loan terms to application_answers as offer_details.* fields
			const offerData = {
				approved_amount: approved_amount || 0,
				interest_rate,
				expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
				...(isOverdraft ? {} : {
					loan_term_months: loan_term_months || 12,
					monthly_payment,
				}),
			};
			
			await saveOfferToApplication(applicationId, offerData);
			
			// Save admin notes if provided
			if (notes) {
				const { applicationAnswers: QApplicationAnswers } = await import('../queries');
				await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
			}
			
			// Transition to APPROVED status using workflow
			const { transitionApplicationStatus } = await import('../services/workflowIntegration');
			const transitionOptions: any = {
				applicationId,
				targetStatus: 'APPROVED',
				actorId: String((req as any).apiKey?.id || 'integration_api'),
				productKey,
				isAgentApplication
			};
			if (notes) transitionOptions.notes = notes;
			await transitionApplicationStatus(transitionOptions);
			
			// Send approval email
			if (userEmail) {
				try {
					const { sendApplicationApproved } = await import('../services/notificationsService');
					await sendApplicationApproved({
						email: userEmail,
						applicationId,
						productName,
						...(approved_amount ? { adminNotes: `Approved amount: N$ ${approved_amount.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` } : {}),
					});
					console.log(`[INTEGRATION] Approval email sent to ${userEmail} for application ${applicationId}`);
				} catch (emailErr) {
					console.error('[INTEGRATION] Failed to send approval email:', emailErr);
					// Don't fail the request if email fails
				}
			}
			
			return res.json({
				success: true,
				applicationId,
				newStatus: 'APPROVED',
				offer: offerData,
			});
		} catch (err: any) {
			console.error('[INTEGRATION] Approval failed:', err);
			if (handleStatusTransitionError(err, res)) return;
			return res.status(500).json({ error: 'approval_failed', message: err?.message });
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
		const { getApplicationBasicInfo } = await import('../queries/applications');
		const result = await getApplicationBasicInfo(applicationId);
		if (!result || result.length === 0) {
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

		// Parse unpaid debit orders
		let unpaidDebitOrders: Array<{ date: string; description: string; month: string }> = [];
		if (verification.unpaid_debit_orders) {
			try {
				unpaidDebitOrders = JSON.parse(verification.unpaid_debit_orders);
			} catch (err) {
				console.error('[INTEGRATIONS] Failed to parse unpaid_debit_orders:', err);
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
			unpaid_debit_order_count: verification.unpaid_debit_order_count ?? 0,
			unpaid_debit_orders: unpaidDebitOrders,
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

/**
 * GET /integrations/applications/:id/invoice-verification
 * Get invoice (vehicle quote) verification summary for a VAF application
 * Returns the most recent verification record with summary data only
 */
router.get(
	'/applications/:id/invoice-verification',
	requireApiKey(['applications:read']),
	logApiKeyRequest,
	async (req: Request, res: Response) => {
		try {
			const applicationId = Number(req.params.id);
			if (isNaN(applicationId) || applicationId <= 0) {
				return res.status(400).json({ error: 'invalid_id' });
			}

			const { getApplicationBasicInfo } = await import('../queries/applications');
			const appResult = await getApplicationBasicInfo(applicationId);
			if (!appResult || appResult.length === 0) {
				return res.status(404).json({ error: 'application_not_found' });
			}

			const { invoiceVerifications: QInvoiceVerifications } = await import('../queries');
			const verifications = await QInvoiceVerifications.getByApplicationId(applicationId);

			if (!verifications || verifications.length === 0 || !verifications[0]) {
				return res.status(404).json({
					error: 'no_verification_found',
					message: 'No invoice verification found for this application'
				});
			}

			const v = verifications[0];

			// Parse flags from JSON string
			let flags: string[] = [];
			if (v.flags) {
				try { flags = JSON.parse(v.flags); } catch {}
			}

			return res.json({
				id: v.id,
				application_id: v.application_id,
				status: v.status,
				declared_make: v.declared_make,
				declared_model: v.declared_model,
				declared_year: v.declared_year,
				declared_price: v.declared_price ? parseFloat(v.declared_price) : null,
				declared_supplier: v.declared_supplier,
				extracted_make: v.extracted_make,
				extracted_model: v.extracted_model,
				extracted_year: v.extracted_year,
				extracted_price: v.extracted_price ? parseFloat(v.extracted_price) : null,
				extracted_supplier: v.extracted_supplier,
				extracted_invoice_number: v.extracted_invoice_number,
				extracted_invoice_date: v.extracted_invoice_date,
				extracted_vin: v.extracted_vin,
				price_variance_percent: v.price_variance_percent ? parseFloat(v.price_variance_percent) : null,
				make_match_status: v.make_match_status,
				model_match_status: v.model_match_status,
				year_match_status: v.year_match_status,
				supplier_match_status: v.supplier_match_status,
				flags: flags,
				reviewed_at: v.reviewed_at,
				created_at: v.created_at,
				updated_at: v.updated_at
			});

		} catch (err: any) {
			console.error('[INTEGRATIONS] Failed to get invoice verification:', err);
			return res.status(500).json({ error: 'server_error' });
		}
	}
);

export default router;

// POST /integrations/applications/:id/edit-answers { edits: [{ key, value }], reason }
router.post('/applications/:id/edit-answers', requireApiKey(['applications:edit']), logApiKeyRequest, validateEditAnswersRequest, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_request' });
    const body = req.body as { edits: Array<{ key: string; value: unknown }>; reason?: string };
    if (!body?.edits || !Array.isArray(body.edits) || body.edits.length === 0) return res.status(400).json({ error: 'invalid_body' });
    
    // Check if application exists
    const { applications: QApplications } = await import('../queries');
    const app = await QApplications.checkApplicationExists(id);
    
    if (!app.length) {
      return res.status(404).json({ error: 'application_not_found', message: 'Application does not exist' });
    }
    
    // Import query functions and audit service
    const { applicationAnswers: QAnswers } = await import('../queries');
    const { audit } = await import('../services/audit');

    for (const e of body.edits) {
      const prev = await QAnswers.getPreviousAnswerValue(id, e.key);

      // Log the edit in audit trail
      await audit({
        actorId: String((req as any).apiKey?.id || 'api'),
        action: 'application.answer.edited',
        resourceType: 'application',
        resourceId: String(id),
        applicationId: String(id),
        ip: (req as any).clientIp || req.ip,
        meta: {
          fieldKey: e.key,
          oldValue: prev[0]?.field_value ?? null,
          newValue: e.value,
          reason: body.reason,
          apiKeyName: (req as any).apiKey?.name,
        },
      });

      const val = String(typeof e.value === 'string' ? e.value : JSON.stringify(e.value));
      await QAnswers.upsertApplicationAnswer(id, e.key, val);
    }
    return res.json({
      success: true,
      answersUpdated: body.edits.length,
      fieldsUpdated: body.edits.map(e => e.key),
      applicationType: 'application',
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
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_request' });
    const { sectionKey, json, reason } = req.body || {};
    if (!sectionKey || json === undefined) return res.status(400).json({ error: 'invalid_body' });
    
    // Check if application exists
    const { applications: QApplications } = await import('../queries');
    const app = await QApplications.checkApplicationExists(id);
    
    if (!app.length) {
      return res.status(404).json({ error: 'application_not_found', message: 'Application does not exist' });
    }
    
    // Import query functions and audit service
    const { applicationSections: QSections } = await import('../queries');
    const { audit } = await import('../services/audit');
    
    const prev = await QSections.getPreviousSectionData(id, sectionKey);

    // Log the section edit
    await audit({
      actorId: String((req as any).apiKey?.id || 'api'),
      action: 'application.section.edited',
      resourceType: 'application',
      resourceId: String(id),
      applicationId: String(id),
      ip: (req as any).clientIp || req.ip,
      meta: {
        sectionKey,
        oldValue: prev[0]?.section_data ?? null,
        newValue: json,
        reason,
        apiKeyName: (req as any).apiKey?.name,
      },
    });

    const secVal = JSON.stringify(json);
    await QSections.upsertSectionAnswer(id, sectionKey, secVal);
    
    return res.json({ 
      ok: true, 
      sectionKey,
      applicationType: 'application'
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
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_request' });
    
    const bodySchema = z.object({
      status: z.string().trim().pipe(z.enum([
        'APPLICATION',
        'DRAFT',
        'SUBMITTED',
        'UNDER_REVIEW',
        'APPROVED',
        'CREDIT_DECLINED',
        'OFFERED',
        'ACCEPTED',
        'OFFER_REJECTED',
        'REFERRED',
        'PENDING_DOCUMENTS',
        'PENDING_CREDIT_APPROVAL',
        'PENDING_CORRECTION',
        'PENDING_INFORMATION',
        'PROCESSING',
        'FULFILLMENT',
        'COMPLETED',
        'CANCELLED'
      ])),
      reason: z.string().optional(),
      notes: z.string().optional(),
      force: z.boolean().optional(),
      auto_approved: z.boolean().optional().default(false)
    });
    
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
    }
    
    const { status, reason, notes, auto_approved } = parsed.data;

    // Credit-decision statuses require the applications:approve scope
    if (CREDIT_DECISION_STATUSES.has(status) && !hasApproveScope(req)) {
      return res.status(403).json({
        error: 'insufficient_scope',
        requiredScopes: ['applications:write', 'applications:approve'],
        message: `Transitioning to '${status}' requires the applications:approve scope.`,
      });
    }

    // auto_approved only makes sense as part of entering PENDING_CREDIT_APPROVAL
    // (it suppresses the credit-team review email for that transition).
    if (auto_approved && status !== 'PENDING_CREDIT_APPROVAL') {
      return res.status(400).json({
        error: 'invalid_combination',
        message: `auto_approved can only be set when status is 'PENDING_CREDIT_APPROVAL', not '${status}'.`,
      });
    }

    // Declaring auto_approved bypasses the human credit-review notification,
    // so it requires the same scope as an actual credit decision.
    if (auto_approved && !hasApproveScope(req)) {
      return res.status(403).json({
        error: 'insufficient_scope',
        requiredScopes: ['applications:write', 'applications:approve'],
        message: `Setting auto_approved requires the applications:approve scope.`,
      });
    }
    
    // Check if application exists
    const { getApplicationWithStatus, getApplicationTypeInfo } = await import('../queries/applications');
    const result = await getApplicationWithStatus(id);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    const app = result[0];
    
    // Get application type to determine if agent application
    const typeInfo = await getApplicationTypeInfo(id);
    const isAgentApplication = typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT';
    
    const oldStatus = app.status;
    
    // Get product key for workflow
    const { products: QProducts } = await import('../queries');
    const productKeyRows = await QProducts.getProductKeyById(app.product_id);
    if (!productKeyRows || productKeyRows.length === 0) {
      return res.status(400).json({ error: 'product_not_found' });
    }
    const productKey = productKeyRows[0].key_slug;
    
    // Check if force mode requested
    const force = req.query.force === 'true' || req.body.force === true;
    
    // Log deprecation warning if force mode is used
    if (force) {
      console.warn(
        `[INTEGRATION] DEPRECATION WARNING: Force mode used for application ${id}. ` +
        `This bypasses workflow validation and may cause data inconsistencies. ` +
        `Please update integration to use proper workflow transitions.`
      );
    }
    
    // Use workflow transition helper with correct isAgentApplication flag
    const { transitionApplicationStatus } = await import('../services/workflowIntegration');
    const transitionOptions: any = {
      applicationId: id,
      targetStatus: status,
      actorId: String((req as any).apiKey?.id || 'integration_api'),
      productKey,
      force,
      isAgentApplication,  // FIXED: Now passes correct flag!
      autoApproved: auto_approved
    };
    const notesValue = reason || notes;
    if (notesValue) transitionOptions.notes = notesValue;
    const transitionResult = await transitionApplicationStatus(transitionOptions);
    
    // Log warnings if present
    if (transitionResult.warnings && transitionResult.warnings.length > 0) {
      console.warn('[INTEGRATION] Status transition warnings:', transitionResult.warnings);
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
        applicationType: isAgentApplication ? 'AGENT' : 'USER',
        workflowTransition: true,
        forced: force,
        autoApproved: auto_approved,
      },
    });
    
    return res.json({ 
      ok: true, 
      application_id: id,
      status,
      old_status: oldStatus,
      application_type: isAgentApplication ? 'AGENT' : 'USER',
      workflow_instance_id: transitionResult.workflowInstanceId,
      message: transitionResult.message,
      warnings: transitionResult.warnings,
      from_state: transitionResult.fromState,
      to_state: transitionResult.toState,
      auto_approved
    });
  } catch (err: any) {
    console.error('[INTEGRATION] Update status failed:', err);
    if (handleStatusTransitionError(err, res)) return;
    return res.status(500).json({ error: 'update_status_failed', message: err?.message });
  }
});

// GET /integrations/users/:userId - Get user profile and KYC data
router.get('/users/:userId', requireApiKey(['users:read']), logApiKeyRequest, async (req, res) => {
  try {
    const userId = req.params.userId;
    
    // Import query functions
    const { users: QUsers } = await import('../queries');
    const { identities: QIdentities } = await import('../queries');
    const { contactDetails: QContactDetails } = await import('../queries');
    const { addresses: QAddresses } = await import('../queries');
    
    // Get user data
    const userRows = await QUsers.getUserForIntegration(String(userId));
    if (!userRows || userRows.length === 0) return res.status(404).json({ error: 'user_not_found' });
    const user = userRows[0];
    
    // Get normalized KYC data from structured tables
    const identityRows = await QIdentities.getIdentityForIntegration(String(userId));
    const contactRows = await QContactDetails.getContactDetailsForIntegration(String(userId));
    const addressRows = await QAddresses.getAddressByType(Number(userId), 'RESIDENTIAL');
    
    return res.json({
      id: user.id,
      email: user.email,
      cellPhone: user.cell_phone,
      kycStatus: user.kyc_status,
      kycPassedAt: user.kyc_passed_at,
      kycValidUntil: user.kyc_valid_until,
      createdAt: user.created_at,
      kyc: {
        identity: identityRows[0] || null,
        contact: contactRows[0] || null,
        address: addressRows || null,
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
    
    // Import query functions
    const { users: QUsers } = await import('../queries');
    const { products: QProducts } = await import('../queries');
    const { forms: QForms } = await import('../queries');
    const { applications: QApplications } = await import('../queries');
    const { applicationAnswers: QAnswers } = await import('../queries');
    const { applicationSections: QSections } = await import('../queries');
    
    // Find user
    const userRows = await QUsers.findUserIdByEmail(user_email);
    if (!userRows || userRows.length === 0) {
      return res.status(400).json({ 
        error: 'user_not_found', 
        message: 'User must be created first. Use the registration endpoint or admin panel.' 
      });
    }
    const userId = userRows[0].id;
    
    // Verify product exists
    const productRows = await QProducts.getProductKeyById(product_id);
    if (!productRows || productRows.length === 0) {
      return res.status(404).json({ error: 'product_not_found' });
    }
    
    // Get the active form definition for this product
    const formDefRows = await QForms.getActiveFormDefinitionByProductId(product_id);
    if (!formDefRows || formDefRows.length === 0) {
      return res.status(400).json({ error: 'no_active_form_definition' });
    }
    const formDefId = formDefRows[0].id;
    
    // Create application
    const result = await QApplications.insertDraftApplication(String(userId), product_id, formDefId);
    const applicationId = result[0].id;
    
    // Initialize workflow instance immediately to ensure status is never NULL
    const productKey = productRows[0]?.key_slug;
    if (productKey) {
      await getOrInitWorkflowInstance(productKey, applicationId);
    }
    
    // Insert answers if provided
    if (answers && Object.keys(answers).length > 0) {
      for (const [key, value] of Object.entries(answers)) {
        await QAnswers.insertApplicationAnswer(applicationId, key, JSON.stringify(value));
      }
    }
    
    // Insert sections if provided
    if (sections && Object.keys(sections).length > 0) {
      for (const [key, value] of Object.entries(sections)) {
        await QSections.insertSectionAnswer(applicationId, key, JSON.stringify(value));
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
    const id = Number(req.params.id);
    
    // Check if this application exists
    const { applicationExists, getApplicationTypeInfo } = await import('../queries/applications');
    const exists = await applicationExists(id);
    
    if (!exists) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // Get application type
    const typeInfo = await getApplicationTypeInfo(id);
    const applicationType = typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT' ? 'AGENT' : 'USER';
    
    // Get documents
    const { documents: QDocuments } = await import('../queries');
    const documents = await QDocuments.getApplicationDocuments(id);
    
    return res.json({ 
      documents,
      application_type: applicationType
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

      // Check if application exists
      const { applicationExists } = await import('../queries/applications');
      const exists = await applicationExists(appId);
      
      if (!exists) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      // Always use unified document type
      const documentType = 'application_document';
      const document = await getDocument(documentType, docId, undefined, true);
      
      if (!document) {
        await logDocumentAccessFailure(req, documentType, docId, 'api_key', 'not_found');
        return res.status(404).json({ error: 'document_not_found' });
      }

      // Verify document belongs to application
      if (Number((document as any).applicationId) !== appId) {
        await logDocumentAccessFailure(req, documentType, docId, 'api_key', 'forbidden');
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          ip: (req.headers['x-forwarded-for'] as string) || req.ip,
          path: req.path,
          reason: 'document_wrong_application',
          metadata: { appId, docId, apiKeyId },
        });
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

      // Check if application exists
      const { applicationExists } = await import('../queries/applications');
      const exists = await applicationExists(appId);
      
      if (!exists) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      // Verify document exists and belongs to application
      const { documents: QDocuments } = await import('../queries');
      const docRows = await QDocuments.checkApplicationDocumentExistsByIdAndAppId(docId, appId);
      
      if (!docRows || docRows.length === 0) {
        return res.status(404).json({ error: 'document_not_found' });
      }
      
      const doc = docRows[0];

      if (Number(doc.application_id) !== appId) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          ip: (req.headers['x-forwarded-for'] as string) || req.ip,
          path: req.path,
          reason: 'document_wrong_application',
          metadata: { appId, docId, apiKeyId },
        });
        return res.status(403).json({ error: 'document_wrong_application' });
      }

      // Generate signed URL (10 min expiry)
      const filename = await getDocumentFilename('application_document', docId);
      const signedUrlOpts: any = {
        ttlSec: 600,
        disposition: 'attachment',
        apiKeyId,
      };
      if (filename !== undefined && filename !== null) {
        signedUrlOpts.filename = filename;
      }
      const { url, expiresAt } = generateSignedUrl('application_document', docId, signedUrlOpts);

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

// GET /integrations/applications/:id/kyc/documents/:docId/download - Direct download of KYC document
router.get(
  '/applications/:id/kyc/documents/:docId/download',
  requireApiKey(['documents:read', 'applications:read']),
  logApiKeyRequest,
  documentDownloadLimiter,
  async (req, res) => {
    const appId = Number(req.params.id);
    const docId = Number(req.params.docId);
    const apiKeyId = (req as any).apiKeyId;

    try {
      if (!appId || !docId) {
        return res.status(400).json({ error: 'invalid_parameters' });
      }

      const { getApplicationOwnership } = await import('../queries/applications');
      const result = await getApplicationOwnership(appId);
      if (!result || result.length === 0) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      const userId = result[0].user_id;
      const { kycDocuments: QKycDocuments } = await import('../queries');
      const docRows = await QKycDocuments.checkKycDocumentBelongsToUser(docId, userId);
      if (!docRows || docRows.length === 0) {
        await logDocumentAccessFailure(req, 'kyc_document', docId, 'api_key', 'not_found');
        return res.status(404).json({ error: 'document_not_found' });
      }

      const document = await getDocument('kyc_document', docId, undefined, true);
      if (!document) {
        await logDocumentAccessFailure(req, 'kyc_document', docId, 'api_key', 'not_found');
        return res.status(404).json({ error: 'document_not_found' });
      }

      const logData: any = {
        documentType: 'kyc_document',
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

      const docKey = docRows[0].doc_key || 'kyc_document';
      const ext = (docRows[0].mime_type === 'application/pdf') ? 'pdf' : 'jpg';
      const filename = `${docKey}_${docId}.${ext}`;
      const streamOpts: any = { disposition: 'attachment', filename };
      await streamDocument(document, res, streamOpts);
    } catch (error: any) {
      console.error('[INTEGRATION] KYC document download failed:', error);
      await logDocumentAccessFailure(req, 'kyc_document', docId, 'api_key', 'error', error.message).catch(console.error);
      if (!res.headersSent) {
        return res.status(500).json({ error: 'download_failed', message: error.message });
      }
    }
  }
);

// POST /integrations/applications/:id/kyc/documents/:docId/link - Generate signed URL for KYC document
router.post(
  '/applications/:id/kyc/documents/:docId/link',
  requireApiKey(['documents:read', 'applications:read']),
  logApiKeyRequest,
  documentDownloadLimiter,
  async (req, res) => {
    const appId = Number(req.params.id);
    const docId = Number(req.params.docId);
    const apiKeyId = (req as any).apiKeyId;

    try {
      if (!appId || !docId) {
        return res.status(400).json({ error: 'invalid_parameters' });
      }

      const { getApplicationOwnership } = await import('../queries/applications');
      const result = await getApplicationOwnership(appId);
      if (!result || result.length === 0) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      const userId = result[0].user_id;
      const { kycDocuments: QKycDocuments } = await import('../queries');
      const docRows = await QKycDocuments.checkKycDocumentBelongsToUser(docId, userId);
      if (!docRows || docRows.length === 0) {
        return res.status(404).json({ error: 'document_not_found' });
      }

      const docRow = docRows[0];
      const ext = (docRow.mime_type === 'application/pdf') ? 'pdf' : 'jpg';
      const filename = `${docRow.doc_key || 'kyc_document'}_${docId}.${ext}`;
      const signedUrlOpts: any = {
        ttlSec: 600,
        disposition: 'attachment',
        apiKeyId,
        filename,
      };
      const { url, expiresAt } = generateSignedUrl('kyc_document', docId, signedUrlOpts);

      return res.json({
        download_url: url,
        expires_at: expiresAt.toISOString(),
        valid_for_seconds: 600,
      });
    } catch (error: any) {
      console.error('[INTEGRATION] KYC document link generation failed:', error);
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


