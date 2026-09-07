import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireProductAccess, requireApplicationAccess } from '../middleware/productAccess';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import { idempotency } from '../middleware/idempotency';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { config } from '../config/config';
import { z } from 'zod';
import crypto from 'node:crypto';
import { updateReviewDecision } from '../services/reviewsAndRisk';
import { sendKycPassed } from '../services/email';
import bcrypt from 'bcryptjs';
import { renderPasswordReset } from '../services/emailTemplates';
import { sendCustomEmail } from '../services/notificationsService';
import { unlockAccountById } from '../services/accountSecurity';
import { cleanupUnverifiedUsers, getUnverifiedUserStats } from '../services/unverifiedUserCleanup';
import { fetchAllApplicationsForExport, applicationsToCSV, getExtensionFromMimeType } from '../services/csvExport';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import apiKeysRouter from './admin.apiKeys';
import { restoreDeletedUser, canRestoreUser } from '../services/userRestorationService';
import { clearAccreditationCache } from '../services/accreditationService';
import { invalidateLookupCategory } from '../services/lookupsCache';
import { 
	kycSessions as QKycSessions, 
	users as QUsers, 
	kycReviews as QKycReviews, 
	products as QProducts, 
	forms as QForms, 
	dropdownValues as QDropdownValues, 
	signatureTemplates as QSignatureTemplates,
	applications as QApplications,
	applicationAnswers as QApplicationAnswers,
	documents as QDocuments,
	kycDocuments as QKycDocuments,
	addresses as QAddresses,
	employmentDetails as QEmploymentDetails,
	userProductAccess as QUserProductAccess,
	agentProfiles as QAgentProfiles,
	adminCapabilities as QAdminCapabilities,
	workflow as QWorkflow,
} from '../queries';
import { withTransaction } from '../queries/base';

const router = Router();

/**
 * Capability-based access control for admin routes.
 *
 * Applies capability checks based on path prefix so individual route handlers
 * don't need to be modified. super_admin bypasses all checks (handled inside
 * requireCapability). Routes not listed here require no capability beyond the
 * existing requireRole('admin') check on each handler.
 */
router.use((req, res, next) => {
  // If req.user is not set, auth hasn't run yet — let each route's requireAuth handle it.
  if (!req.user) return next();

  const path = req.path;
  const userRoles = req.user.roles ?? [];
  // super_admin bypasses everything
  if (userRoles.includes('super_admin')) return next();

  // User management routes
  if (
    path.startsWith('/users') ||
    path.startsWith('/deleted-users') ||
    path.startsWith('/bulk-upload') ||
    path.startsWith('/agent-profile-fields')
  ) {
    return requireCapability(ADMIN_CAPABILITIES.USER_MANAGEMENT)(req, res, next);
  }

  // Product / form configuration routes
  if (path.startsWith('/products') || path.startsWith('/form-definitions')) {
    return requireCapability(ADMIN_CAPABILITIES.FORM_MANAGEMENT)(req, res, next);
  }

  return next();
});

/**
 * Convert flat dot-notation keys to nested object structure
 * Example: { 'main_insured.first_name': 'John' } => { main_insured: { first_name: 'John' } }
 */
function convertDotNotationToNested(flat: Record<string, any>): Record<string, any> {
  const nested: Record<string, any> = {};
  
  for (const [key, value] of Object.entries(flat)) {
    if (key.includes('.')) {
      // Split on first dot only to handle nested sections
      const parts = key.split('.');
      const section = parts[0];
      const rest = parts.slice(1);
      const fieldKey = rest.join('.');
      
      if (!section) continue; // Skip if no section name
      
      if (!nested[section]) {
        nested[section] = {};
      }
      
      if (fieldKey) {
        nested[section][fieldKey] = value;
      } else {
        nested[section] = value;
      }
    } else {
      // No dot, keep as-is
      nested[key] = value;
    }
  }
  
  return nested;
}

// Mount API Keys management routes
router.use('/', apiKeysRouter);
// POST /admin/kyc/reviews/:sessionId { action, reason?, notes? }
router.post('/kyc/reviews/:sessionId', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const sessionId = Number(req.params.sessionId);
  const body = z.object({ action: z.enum(['APPROVE','REJECT']), reason: z.string().optional(), notes: z.string().optional() }).safeParse(req.body);
  if (!Number.isFinite(sessionId) || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get session and user info
    const sessRowsResult: unknown = await QKycSessions.getKycSessionWithUserId(sessionId);
    const sessRows: any[] = Array.isArray(sessRowsResult) ? sessRowsResult : [];
    if (!sessRows.length || !sessRows[0]) return res.status(404).json({ error: 'session_not_found' });
    const session = sessRows[0];
    const userId = session.user_id;
    
    // Update review decision
    const reviewParams: any = {
      kycSessionId: sessionId,
      status: body.data.action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      reviewerId: String((req as any).user?.id || '')
    };
    if (body.data.reason) reviewParams.reason = body.data.reason;
    if (body.data.notes) reviewParams.notes = body.data.notes;
    await updateReviewDecision(reviewParams);
    
    // Update KYC session and user status atomically
    const newStatus = body.data.action === 'APPROVE' ? 'PASSED' : 'FAILED';
    await withTransaction(async (qr) => {
      await QKycSessions.updateKycSessionStatusSimple(sessionId, newStatus, qr);
      if (body.data.action === 'APPROVE' && userId) {
        const validUntil = new Date(Date.now() + env.KYC_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
        await QUsers.updateUserKycStatusPassed(userId, validUntil, sessionId, qr);
      } else if (body.data.action === 'REJECT' && userId) {
        await QUsers.updateUserKycStatusFailed(userId, sessionId, qr);
      }
    });
    
    // Send email notification (async, don't wait)
    if (userId && body.data.action === 'APPROVE') {
      // Get user email
      const userRowsResult: unknown = await QUsers.getUserEmailById(userId);
      const userRows: any[] = Array.isArray(userRowsResult) ? userRowsResult : [];
      if (userRows.length && userRows[0]) {
        const emailParams: any = {
          email: userRows[0].email,
          kycSessionId: sessionId
        };
        if (env.FRONTEND_ORIGIN) emailParams.frontendUrl = env.FRONTEND_ORIGIN;
        import('../services/featureFlags').then(({ shouldSendClientEmail }) =>
          shouldSendClientEmail(userRows[0].email).then(send => {
            if (send) {
              sendKycPassed(emailParams).catch(err => {
                logger.error('Failed to send KYC passed email', { err });
              });
            } else {
              logger.info('KYC passed email suppressed (default address or toggle off)', { kycSessionId: sessionId });
            }
          })
        ).catch(err => logger.error('Failed to check client email flag', { err }));
      }
    }
    
    return res.status(200).json({ ok: true, status: newStatus });
  } catch (err) {
    logger.error('Review update failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'review_update_failed' });
  }
});

// GET /admin/kyc/reviews?status=PENDING
router.get('/kyc/reviews', requireAuth, requireRole('admin'), async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'PENDING';
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rowsResult: unknown = await QKycReviews.getKycReviewsByStatus(status, 200, 0);
    const rows: any[] = Array.isArray(rowsResult) ? rowsResult : [];
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.reviews.list',
      resourceType: 'kyc_reviews',
      resourceId: 'list',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, status, count: rows.length },
    });
    return res.json({ items: rows });
  } catch (err) {
    logger.error('Reviews list failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'reviews_list_failed' });
  }
});

// POST /admin/risk/events { kycSessionId, eventType, riskLevel, riskScore?, description, source, metadata? }
router.post('/risk/events', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const body = z.object({ 
    kycSessionId: z.coerce.number().int().positive(), 
    eventType: z.string().min(1), 
    riskLevel: z.enum(['LOW','MEDIUM','HIGH','CRITICAL']).default('LOW'), 
    riskScore: z.number().min(0).max(100).optional(),
    description: z.string().min(1),
    source: z.string().min(1).default('admin'),
    metadata: z.record(z.string(), z.unknown()).optional() 
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request', details: body.error });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const resultResult: unknown = await QKycReviews.insertRiskEvent({
      kycSessionId: body.data.kycSessionId,
      eventType: body.data.eventType,
      riskLevel: body.data.riskLevel,
      riskScore: body.data.riskScore ?? 0,
      description: body.data.description,
      source: body.data.source,
      metadata: body.data.metadata ? JSON.stringify(body.data.metadata) : null,
    });
    const result: any[] = Array.isArray(resultResult) ? resultResult : [];
    await audit({
      actorId: String(req.user!.id),
      action: 'risk.event.create',
      resourceType: 'kyc_session',
      resourceId: String(body.data.kycSessionId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, eventType: body.data.eventType, riskLevel: body.data.riskLevel },
    });
    return res.status(201).json({ ok: true, riskEventId: Number(result[0]?.id) });
  } catch (err) {
    logger.error('Risk event creation failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'risk_event_failed' });
  }
});


// POST /admin/forms/:product/activate { version }
router.post('/forms/:product/activate', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const productKey = String(req.params.product || '').trim();
  const version = Number((req.body?.version ?? '').toString());
  if (!productKey || !Number.isFinite(version)) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const prodResult: unknown = await QProducts.getProductIdByKey(productKey);
    const prod: any[] = Array.isArray(prodResult) ? prodResult : [];
    if (!prod.length || !prod[0]) return res.status(404).json({ error: 'product_not_found' });
    const productId = Number(prod[0].id);
    const formResult: unknown = await QForms.getFormDefinitionByProductIdAndVersion(productId, version);
    const form: any[] = Array.isArray(formResult) ? formResult : [];
    if (!form.length || !form[0]) return res.status(404).json({ error: 'form_version_not_found' });
    await QForms.deactivateAllFormDefinitionsByProductId(productId);
    await QForms.activateFormDefinitionById(form[0].id);
    await audit({
      actorId: String(req.user!.id),
      action: 'form.activate',
      resourceType: 'form',
      resourceId: String(form[0].id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, productKey, version },
    });
    return res.status(204).send();
  } catch (err) {
    logger.error('Form activate failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'activate_failed' });
  }
});

// POST /admin/lookups/:category { value,label,sortOrder?,isActive? }
router.post('/lookups/:category', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const category = String(req.params.category || '').trim();
  const { value, label } = req.body || {};
  const sortOrder = Number.isFinite(Number(req.body?.sortOrder)) ? Number(req.body.sortOrder) : 0;
  const isActive = req.body?.isActive === undefined ? 1 : (req.body.isActive ? 1 : 0);
  if (!category || !value || !label) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const existsResult: unknown = await QDropdownValues.getDropdownValueByCategoryAndValue(category, value);
    const exists: any[] = Array.isArray(existsResult) ? existsResult : [];
    if (exists.length && exists[0]) {
      await QDropdownValues.updateDropdownValue(exists[0].id, label, sortOrder, isActive);
    } else {
      await QDropdownValues.insertDropdownValue({ category, value, label, sortOrder, isActive });
    }
    invalidateLookupCategory(category);
    await audit({
      actorId: String(req.user!.id),
      action: 'lookup.upsert',
      resourceType: 'lookup',
      resourceId: String(category),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, category, value },
    });
    return res.status(204).send();
  } catch (err) {
    logger.error('Lookup upsert failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'lookup_upsert_failed' });
  }
});

// GET /admin/config → selected runtime flags
router.get('/config', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({
    FACE_MATCH_THRESHOLD: env.FACE_MATCH_THRESHOLD,
    KYC_MAX_SYNC_PAGES: env.KYC_MAX_SYNC_PAGES,
    LIVENESS_MODE: env.LIVENESS_MODE,
    STORAGE_KIND: 'local',
  });
});

// PUT /admin/users/:userId/roles - Update user roles
router.put('/users/:userId/roles', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const userId = req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'user_id_required' });
    }

    const body = z.object({
      roles: z.array(z.enum(['admin', 'agent', 'user', 'ops'])).min(1),
    }).safeParse(req.body);

    if (!body.success) {
      return res.status(400).json({ 
        error: 'invalid_request', 
        details: body.error.format() 
      });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if user exists
    const userRows = await QUsers.getUserById(userId);
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    const user = userRows[0];
    const newRoles = body.data.roles;
    const rolesJson = JSON.stringify(newRoles);
    
    // Get old roles from JSON column
    const oldRoles = user.roles ? JSON.parse(user.roles) : [];

    // Update roles JSON column
    await QUsers.updateUserRoles(userId, rolesJson);

    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'user.roles_updated',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        oldRoles,
        newRoles,
        userEmail: user.email 
      }
    });

    return res.json({
      success: true,
      userId: Number(userId),
      roles: newRoles,
      previousRoles: oldRoles,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    logger.error('Update user roles failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'update_roles_failed' });
  }
});

// GET /admin/users/:userId/product-access - Get products accessible by a user
router.get('/users/:userId/product-access', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const userId = req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'user_id_required' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if user exists
    const userRows = await QUsers.getUserById(userId);
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Get authorized products
    const products = await QUserProductAccess.getAuthorizedProducts(userId);
    const accessCount = await QUserProductAccess.getUserAccessCount(userId);

    return res.json({
      userId: Number(userId),
      userEmail: userRows[0].email,
      products,
      totalCount: accessCount,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    logger.error('Get user product access failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_product_access_failed' });
  }
});

// POST /admin/users/:userId/product-access - Grant product access to a user
router.post('/users/:userId/product-access', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const userId = req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'user_id_required' });
    }

    const body = z.object({
      productId: z.coerce.number().int().positive(),
    }).safeParse(req.body);

    if (!body.success) {
      return res.status(400).json({ 
        error: 'invalid_request', 
        details: body.error.format() 
      });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if user exists
    const userRows = await QUsers.getUserById(userId);
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Check if product exists
    const productRows = await QProducts.getProductById(body.data.productId);
    if (!productRows.length) {
      return res.status(404).json({ error: 'product_not_found' });
    }

    // Grant access (idempotent - won't fail if already granted)
    await QUserProductAccess.grantProductAccess(userId, body.data.productId, req.user!.id);

    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'user.product_access_granted',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        productId: body.data.productId,
        productName: productRows[0].name,
        userEmail: userRows[0].email 
      }
    });

    return res.json({
      success: true,
      userId: Number(userId),
      productId: body.data.productId,
      productName: productRows[0].name,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    logger.error('Grant product access failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'grant_product_access_failed' });
  }
});

// DELETE /admin/users/:userId/product-access/:productId - Revoke product access from a user
router.delete('/users/:userId/product-access/:productId', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const userId = req.params.userId;
    const productId = req.params.productId;
    
    if (!userId || !productId) {
      return res.status(400).json({ error: 'user_id_and_product_id_required' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if user exists
    const userRows = await QUsers.getUserById(userId);
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Check if product exists
    const productRows = await QProducts.getProductById(Number(productId));
    if (!productRows.length) {
      return res.status(404).json({ error: 'product_not_found' });
    }

    // Revoke access
    await QUserProductAccess.revokeProductAccess(userId, productId);

    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'user.product_access_revoked',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        productId: Number(productId),
        productName: productRows[0].name,
        userEmail: userRows[0].email 
      }
    });

    return res.json({
      success: true,
      userId: Number(userId),
      productId: Number(productId),
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    logger.error('Revoke product access failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'revoke_product_access_failed' });
  }
});

// GET /admin/products - List all products
router.get('/products', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const products = await QProducts.listAllProducts();

    return res.json({
      products,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    logger.error('List products failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'list_products_failed' });
  }
});

// GET /admin/products/:productId/users - Get all users with access to a product
router.get('/products/:productId/users', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const productId = req.params.productId;
    if (!productId) {
      return res.status(400).json({ error: 'product_id_required' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if product exists
    const productRows = await QProducts.getProductById(Number(productId));
    if (!productRows.length) {
      return res.status(404).json({ error: 'product_not_found' });
    }

    // Get users with access
    const users = await QUserProductAccess.getUsersWithProductAccess(productId);
    const accessCount = await QUserProductAccess.getProductAccessCount(productId);

    return res.json({
      productId: Number(productId),
      productName: productRows[0].name,
      users,
      totalCount: accessCount,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    logger.error('Get product users failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_product_users_failed' });
  }
});

// POST /admin/users/:userId/unlock - Manually unlock a locked user account
router.post('/users/:userId/unlock', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    const adminUserId = String(req.user!.id);

    if (!userId || isNaN(userId)) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }

    const result = await unlockAccountById(userId);

    if (!result.success) {
      return res.status(500).json({ error: 'unlock_failed' });
    }

    await audit({
      actorId: adminUserId,
      action: 'user.unlock',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, userId },
    });

    return res.json({
      ok: true,
      message: result.email
        ? `Account for ${result.email} has been unlocked`
        : `Account has been unlocked`,
      unlockedBy: adminUserId,
    });
  } catch (err) {
    logger.error('Unlock account failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'unlock_account_failed' });
  }
});

// POST /admin/users/:userId/disable - Disable a user account
router.post('/users/:userId/disable', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const userId = String(req.params.userId || '');
    if (!userId) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }

    const adminUserId = String(req.user!.id);
    if (userId === adminUserId) {
      return res.status(400).json({ error: 'cannot_disable_self' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const userRows = await QUsers.findUserByIdWithHash(userId);
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    await QUsers.setUserDisabled(userId);

    await audit({
      actorId: adminUserId,
      action: 'user.disable',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, disabledBy: adminUserId },
    });

    return res.json({ ok: true, message: `User ${userId} has been disabled` });
  } catch (err) {
    logger.error('Disable user failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'disable_user_failed' });
  }
});

// POST /admin/users/:userId/enable - Re-enable a disabled user account
router.post('/users/:userId/enable', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const userId = String(req.params.userId || '');
    if (!userId) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const userRows = await QUsers.findUserByIdWithHash(userId);
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    await QUsers.setUserEnabled(userId);

    await audit({
      actorId: String(req.user!.id),
      action: 'user.enable',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, enabledBy: String(req.user!.id) },
    });

    return res.json({ ok: true, message: `User ${userId} has been enabled` });
  } catch (err) {
    logger.error('Enable user failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'enable_user_failed' });
  }
});

// POST /admin/users/:userId/reset-password - Admin reset user password
router.post('/users/:userId/reset-password', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const userId = String(req.params.userId || '');
    if (!userId) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }

    const body = z.object({
      sendEmail: z.boolean().optional().default(true),
      temporaryPassword: z.string().min(8).optional()
    }).safeParse(req.body);

    if (!body.success) {
      return res.status(400).json({ 
        error: 'invalid_request', 
        details: body.error.format() 
      });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Get user
    const { users: QUsers } = await import('../queries');
    const userRows = await QUsers.findUserByIdWithHash(userId);
    
    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    const user = userRows[0];

    // Generate temporary password if not provided
    const generateRandomPassword = (length: number): string => {
      const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
      let password = '';
      for (let i = 0; i < length; i++) {
        password += charset.charAt(Math.floor(Math.random() * charset.length));
      }
      return password;
    };

    const tempPassword = body.data.temporaryPassword || generateRandomPassword(12);
    
    // Hash and update password
    const bcrypt = await import('bcryptjs');
    const newHash = await bcrypt.hash(tempPassword, 12);
    await QUsers.updatePasswordHash(user.id, newHash);

    // Set password reset required flag
    await QUsers.setPasswordResetRequired(user.id, true);

    // Unlock account in case it was locked due to failed login attempts
    await unlockAccountById(user.id);

    // Audit log
    await audit({ 
      actorId: String(req.user!.id), 
      action: 'admin.user.password.reset', 
      resourceType: 'user', 
      resourceId: String(user.id), 
      applicationId: null, 
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        resetBy: req.user!.email,
        emailSent: body.data.sendEmail 
      } 
    });

    // Send email if requested
    if (body.data.sendEmail) {
      try {
        const { sendPasswordReset } = await import('../services/email');
        
        // Note: For admin-initiated password resets, the reset link is not shown in the email
        // The user is expected to use the temporary password and change it on login
        const frontendUrl = env.FRONTEND_URL || config.urls.frontend || 'https://nedaccess.today-ww.net';
        await sendPasswordReset({ 
          email: user.email, 
          resetUrl: frontendUrl, // Not used in email when temporaryPassword is set
          temporaryPassword: tempPassword 
        });
      } catch (emailError) {
        logger.error('Failed to send password reset email', { err: emailError, userId: req.user?.id });
        // Continue even if email fails - admin still has temp password
      }
    }

    return res.json({ 
      ok: true, 
      message: 'Password reset successful',
      temporaryPassword: tempPassword,
      userId: user.id
    });
  } catch (err) {
    logger.error('Reset password failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'reset_password_failed' });
  }
});

// PUT /admin/users/:userId/agent-number - Assign or update agent number
router.put('/users/:userId/agent-number', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const userId = req.params.userId;
    if (!userId) {
      return res.status(400).json({ error: 'user_id_required' });
    }

    const body = z.object({
      agentNumber: z.string().min(1).max(50).regex(/^[a-zA-Z0-9]+$/, 'Agent number must be alphanumeric')
    }).safeParse(req.body);

    if (!body.success) {
      return res.status(400).json({ 
        error: 'invalid_request', 
        details: body.error.format() 
      });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if user exists
    const userRows = await QUsers.getUserWithAgentNumber(userId);

    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    const user = userRows[0];
    const { agentNumber } = body.data;

    // Check if agent number is already assigned to another user
    const duplicateCheck = await QUsers.checkDuplicateAgentNumber(agentNumber, userId);

    if (duplicateCheck.length) {
      return res.status(409).json({ 
        error: 'agent_number_already_exists',
        message: `Agent number ${agentNumber} is already assigned to user ${duplicateCheck[0].email}`,
        existingUserId: duplicateCheck[0].id,
        existingUserEmail: duplicateCheck[0].email
      });
    }

    // Update agent number
    await QUsers.updateUserAgentNumber(userId, agentNumber);

    // Clear accreditation cache for this agent so the new number takes effect immediately
    const previousAgentNumber = user.agent_number as string | null;
    if (previousAgentNumber) clearAccreditationCache(previousAgentNumber);

    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'user.agent_number_assigned',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        agentNumber, 
        previousAgentNumber: user.agent_number || null,
        userEmail: user.email 
      }
    });

    return res.json({
      success: true,
      userId,
      agentNumber,
      previousAgentNumber: user.agent_number || null,
      message: `Agent number ${agentNumber} assigned successfully`
    });
  } catch (err) {
    logger.error('Assign agent number failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'assign_agent_number_failed' });
  }
});

// POST /admin/applications/:id/cancel { reason, notes? }
router.post('/applications/:id/cancel', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ 
    reason: z.string().min(5).max(500),
    notes: z.string().max(1000).optional()
  }).safeParse(req.body);
  
  if (!params.success || !body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error?.flatten() });
  }
  
  const applicationId = params.data.id;
  const { reason, notes } = body.data;
  
  try {
    const { getApplicationForWorkflow } = await import('../queries/applications');
    const result = await getApplicationForWorkflow(applicationId);
    
    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const app = result[0];
    // Always use unified applications table
    const tableName = 'applications';
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Prevent cancelling already completed/approved applications
    if (['APPROVED', 'COMPLETED', 'ACCEPTED'].includes(app.status)) {
      return res.status(409).json({ 
        error: 'cannot_cancel_approved_application',
        message: 'Cannot cancel an application that has been approved or completed',
        currentStatus: app.status
      });
    }
    
    // Update status to CANCELLED
    await QApplications.updateApplicationStatusByTable(tableName, applicationId, 'CANCELLED');
    
    // Update status in answers for visibility
    const statusValue = JSON.stringify('CANCELLED');
    await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'app.status', statusValue);
    
    // Store cancellation reason
    const reasonValue = JSON.stringify({ 
      reason, 
      notes, 
      cancelled_at: new Date().toISOString(), 
      cancelled_by: req.user!.id,
      cancelled_by_role: 'admin',
      old_status: app.status
    });
    await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'app.cancellation', reasonValue);
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'application.cancel',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { reason, notes, oldStatus: app.status }
    });
    
    return res.json({ 
      success: true, 
      applicationId, 
      status: 'CANCELLED',
      reason,
      oldStatus: app.status,
      message: 'Application cancelled successfully'
    });
  } catch (err) {
    logger.error('Cancel application failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'cancel_failed' });
  }
});

// ============================================================================
// Signature Template Management
// ============================================================================

// GET /admin/signature-templates/:productKey - List templates for product
router.get('/signature-templates/:productKey', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const productKey = String(req.params.productKey || '');
    if (!productKey) return res.status(400).json({ error: 'invalid_product_key' });
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const templatesResult: unknown = await QSignatureTemplates.getSignatureTemplatesByProductKey(productKey);
    const templates: any[] = Array.isArray(templatesResult) ? templatesResult : [];
    
    res.json({ templates });
  } catch (err) {
    logger.error('List signature templates failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'list_templates_failed' });
  }
});

// GET /admin/signature-templates/:productKey/:templateKey - Get single template
router.get('/signature-templates/:productKey/:templateKey', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const productKey = String(req.params.productKey || '');
    const templateKey = String(req.params.templateKey || '');
    if (!productKey || !templateKey) return res.status(400).json({ error: 'invalid_params' });
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const templatesResult: unknown = await QSignatureTemplates.getSignatureTemplateByProductKeyAndTemplateKey(productKey, templateKey);
    const templates: any[] = Array.isArray(templatesResult) ? templatesResult : [];
    
    if (templates.length === 0 || !templates[0]) {
      return res.status(404).json({ error: 'template_not_found' });
    }
    
    res.json({ template: templates[0] });
  } catch (err) {
    logger.error('Get signature template failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'get_template_failed' });
  }
});

// POST /admin/signature-templates - Create/Update template (upsert)
router.post('/signature-templates', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { productKey, templateKey, docKey, templateHtml, requiredFields, isActive } = req.body;
    
    // Validate required fields
    if (!productKey || !templateKey || !docKey || !templateHtml) {
      return res.status(400).json({ error: 'missing_required_fields' });
    }
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Check if template exists
    const existingResult: unknown = await QSignatureTemplates.getSignatureTemplateByProductKeyAndTemplateKey(productKey, templateKey);
    const existing: any[] = Array.isArray(existingResult) ? existingResult : [];
    
    const requiredFieldsJson = requiredFields ? JSON.stringify(requiredFields) : null;
    const activeFlag = isActive !== undefined ? isActive : true;
    
    if (existing.length > 0 && existing[0]) {
      // Update
      await QSignatureTemplates.updateSignatureTemplate({
        productKey,
        templateKey,
        docKey,
        templateHtml,
        requiredFields: requiredFieldsJson,
        isActive: activeFlag,
      });
      
      await audit({
        actorId: String(req.user!.id),
        action: 'signature_template.upsert',
        resourceType: 'signature_template',
        resourceId: `${productKey}:${templateKey}`,
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, productKey, templateKey, operation: 'update' },
      });
      res.json({ message: 'template_updated', productKey, templateKey });
    } else {
      // Insert
      await QSignatureTemplates.insertSignatureTemplate({
        productKey,
        templateKey,
        docKey,
        templateHtml,
        requiredFields: requiredFieldsJson,
        isActive: activeFlag,
      });
      await audit({
        actorId: String(req.user!.id),
        action: 'signature_template.upsert',
        resourceType: 'signature_template',
        resourceId: `${productKey}:${templateKey}`,
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, productKey, templateKey, operation: 'create' },
      });
      res.json({ message: 'template_created', productKey, templateKey });
    }
  } catch (err) {
    logger.error('Upsert signature template failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'upsert_template_failed' });
  }
});

// DELETE /admin/signature-templates/:productKey/:templateKey - Delete template
router.delete('/signature-templates/:productKey/:templateKey', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const productKey = String(req.params.productKey || '');
    const templateKey = String(req.params.templateKey || '');
    if (!productKey || !templateKey) return res.status(400).json({ error: 'invalid_params' });
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    await QSignatureTemplates.deleteSignatureTemplate(productKey, templateKey);
    await audit({
      actorId: String(req.user!.id),
      action: 'signature_template.delete',
      resourceType: 'signature_template',
      resourceId: `${productKey}:${templateKey}`,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, productKey, templateKey },
    });
    res.json({ message: 'template_deleted', productKey, templateKey });
  } catch (err) {
    logger.error('Delete signature template failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'delete_template_failed' });
  }
});

// POST /admin/signature-templates/preview - Test template rendering
router.post('/signature-templates/preview', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { templateHtml, testData } = req.body;
    
    if (!templateHtml) {
      return res.status(400).json({ error: 'missing_template_html' });
    }
    
    const Mustache = require('mustache');
    const data = testData || {
      application: { id: 123, productName: 'Test Product', submittedAt: '2025-01-15 12:00', status: 'SUBMITTED' },
      applicant: { main_insured_first_name: 'John', main_insured_surname: 'Doe', main_insured_id_passport: '12345678' },
      signatures: { declaration_signature: '<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" style="max-width: 400px;" />' },
      termsAndConditions: '<p>Terms and conditions text here...</p>',
      generatedAt: '2025-01-15 12:00',
      certificateId: 'SIG-123-test-1234567890'
    };
    
    const html = Mustache.render(templateHtml, data);
    
    res.json({ html, message: 'preview_generated' });
  } catch (err) {
    logger.error('Preview signature template failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'preview_failed', details: err instanceof Error ? err.message : 'Unknown error' });
  }
});

// ============================================================================
// WORKFLOW ACTIONS - Get available transitions for an application
// ============================================================================

// GET /admin/applications/:id/workflow-actions
router.get('/applications/:id/workflow-actions', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  
  try {
    const { getApplicationWithStatus } = await import('../queries/applications');
    const result = await getApplicationWithStatus(params.data.id);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get product key
    const prod = await QApplications.getProductKeySlugById(result[0].product_id);
    if (!prod.length) return res.status(404).json({ error: 'product_not_found' });
    const productKey = String(prod[0].key_slug);
    
    // Get workflow definition
    const { getWorkflowDefinition, getWorkflowInstance } = await import('../services/workflow');
    
    let currentState = result[0].status;
    let availableTransitions: Array<{ action?: string; to: string; label?: string }> = [];
    
    try {
      const def = await getWorkflowDefinition(productKey);
      const instance = await getWorkflowInstance(productKey, params.data.id, undefined);
      
      if (instance) {
        currentState = instance.current_state;
      }
      
      // Find current state in workflow
      const state = def.states.find(s => s.key === currentState);
      if (state && state.transitions) {
        // Filter transitions that the current user can perform
        const userRoles = req.user?.roles || [];
        const canEdit = !state.editableBy || state.editableBy.length === 0 || 
          userRoles.some(r => state.editableBy?.includes(r));
        
        if (canEdit) {
          const userRolesForCap = req.user?.roles || [];
          const isAdminActor = userRolesForCap.some((r) =>
            ['admin', 'super_admin'].includes(r),
          );

          // Resolve which capabilities the actor holds (OPS users only; admins bypass)
          let actorCapabilities: string[] = [];
          if (!isAdminActor && req.user?.id) {
            try {
              const { adminCapabilities: QCapabilities } = await import('../queries');
              actorCapabilities = await QCapabilities.getCapabilitiesForUser(req.user.id);
            } catch { /* non-fatal; if lookup fails, show no capability-gated buttons */ }
          }

          availableTransitions = state.transitions
            .filter(t => {
              if (t.when) return false; // Only show manual transitions
              // Hide system-only transitions (e.g. expire_offer fired by the worker)
              if (t.roles && t.roles.includes('system')) return false;
              // Hide transitions that require a capability the actor doesn't hold
              if (t.requiresCapability && !isAdminActor) {
                return actorCapabilities.includes(t.requiresCapability);
              }
              return true;
            })
            .map(t => {
              const result: { to: string; label: string; action?: string } = {
                to: t.to,
                label: t.action ? t.action.charAt(0).toUpperCase() + t.action.slice(1).replace(/_/g, ' ') : t.to
              };
              if (t.action !== undefined) {
                result.action = t.action;
              }
              return result;
            });
        }
      }
      
      return res.json({
        applicationId: params.data.id,
        productKey,
        currentState,
        availableTransitions,
        isTerminal: def.states.find(s => s.key === currentState)?.terminal || false
      });
    } catch (wfErr: any) {
      // No workflow defined for this product - return empty transitions
      console.warn(`[WORKFLOW] No workflow for product ${productKey}:`, wfErr.message);
      return res.json({
        applicationId: params.data.id,
        productKey,
        currentState,
        availableTransitions: [],
        isTerminal: ['COMPLETED', 'CREDIT_DECLINED', 'CANCELLED', 'DISBURSEMENT', 'OFFER_REJECTED', 'OFFER_EXPIRED'].includes(currentState),
        noWorkflow: true
      });
    }
  } catch (err) {
    logger.error('Get workflow actions failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'workflow_actions_failed' });
  }
});

// POST /admin/applications/:id/transition { action: string }
// Generic workflow transition endpoint - replaces approve/reject with workflow-aware actions
router.post('/applications/:id/transition', requireAuth, requireRole('admin', 'ops'), requireApplicationAccess, idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ 
    action: z.string().min(1),
    notes: z.string().optional()
  }).safeParse(req.body);
  
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });

  // Corrections note is mandatory — agent needs to know what to fix
  if (body.data.action === 'flag_for_correction' && !body.data.notes?.trim()) {
    return res.status(400).json({ error: 'correction_note_required', message: 'A correction note is required when flagging an application for corrections' });
  }
  
  try {
    const { getApplicationForWorkflow } = await import('../queries/applications');
    const result = await getApplicationForWorkflow(params.data.id);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get product key
    const prod = await QApplications.getProductKeySlugById(result[0].product_id);
    if (!prod.length) return res.status(404).json({ error: 'product_not_found' });
    const productKey = String(prod[0].key_slug);
    
    // Perform workflow transition
    const { transitionWorkflow } = await import('../services/workflow');
    const typeInfo = await import('../queries/applications').then(m => m.getApplicationTypeInfo(params.data.id));
    const isAgentApplication = typeInfo && typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT';

    // Map generic action aliases to target states so that callers using 'approve'/'reject'/etc.
    // still work even when the workflow defines custom action names like 'credit_approve'.
    const ACTION_ALIASES: Record<string, string> = {
      approve:  'APPROVED',
      decline:  'CREDIT_DECLINED',
      reject:   'CREDIT_DECLINED',
      complete: 'COMPLETED',
      cancel:   'CANCELLED',
      refer:    'REFERRED',
    };
    const aliasTo = ACTION_ALIASES[body.data.action];

    const transition = await transitionWorkflow({
      productKey,
      applicationId: params.data.id,
      actorId: req.user!.id,
      actorRoles: req.user!.roles || [],
      action: body.data.action,
      ...(aliasTo !== undefined && { to: aliasTo }),
      ...(body.data.notes !== undefined && { payload: { notes: body.data.notes } }),
      isAgentApplication
    });

    // When the transition lands on APPROVED, copy admin_decision.* → offer_details.* so the
    // has_offer auto-transition to OFFERED fires correctly.
    if (transition.to === 'APPROVED') {
      try {
        const answers = await QApplications.getApplicationAnswers(params.data.id);
        const amap: Record<string, string> = {};
        for (const r of answers) amap[r.field_key] = r.field_value;

		const amt  = parseFloat(amap['admin_decision.approved_amount'] ?? '0');
        const rate = parseFloat(amap['admin_decision.interest_rate'] ?? '0');
        const term = parseInt(amap['admin_decision.loan_term_months'] ?? '0', 10);

        if (amt > 0 && rate >= 0 && (productKey === 'overdraft' || term > 0)) {
          const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
          if (productKey === 'overdraft') {
            await QApplications.saveOfferToApplication(params.data.id, {
              approved_amount: amt,
              interest_rate: rate,
              expires_at: expiresAt,
            });
          } else {
            const { calculateMonthlyPayment } = await import('../services/loanCalculations');
            const monthly = parseFloat(amap['admin_decision.monthly_payment'] ?? '0') ||
              calculateMonthlyPayment(amt, rate, term);

            await QApplications.saveOfferToApplication(params.data.id, {
              approved_amount: amt,
              interest_rate:   rate,
              loan_term_months: term,
              monthly_payment:  monthly,
              expires_at: expiresAt,
            });
          }

          const { attemptAutoTransition } = await import('../services/workflow');
          await attemptAutoTransition(productKey, params.data.id, String(req.user!.id), req.user!.roles || []);
        }
      } catch (offerErr) {
        logger.warn('Could not auto-save offer on APPROVED transition', { err: offerErr });
        // Non-fatal — transition already succeeded
      }
    }

    // Clear stale quote data and signatures when flagging a quoted insurance
    // application for corrections
    if (
      transition.to === 'PENDING_CORRECTION' &&
      ['funeral_cover_tcs', 'funeral_fixed', 'life_cover'].includes(productKey)
    ) {
      try {
        const { applications: QApps } = await import('../queries');
        await QApps.clearFuneralQuoteAnswers(params.data.id);
      } catch (clearErr) {
        logger.warn('Could not clear quote answers on PENDING_CORRECTION', { err: clearErr, applicationId: params.data.id });
        // Non-fatal — transition already succeeded; admin can retry if needed
      }
    }

    // Persist decline reason when credit is declined
    if (transition.to === 'CREDIT_DECLINED' && body.data.notes) {
      try {
        await QApplications.updateApplicationRejectionReason(params.data.id, body.data.notes);
        await QApplicationAnswers.upsertApplicationAnswer(
          params.data.id,
          'admin_decision.rejection_reason',
          JSON.stringify(body.data.notes)
        );
      } catch (declineErr) {
        logger.warn('Could not persist decline reason', { err: declineErr });
      }
    }
    
    // Mirror status into answers for visibility (unified table)
    const val = JSON.stringify(transition.to);
    await QApplicationAnswers.upsertApplicationAnswer(params.data.id, 'app.status', val);
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: `application.${body.data.action}`,
      resourceType: 'application',
      resourceId: String(params.data.id),
      applicationId: String(params.data.id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { from: transition.from, to: transition.to, notes: body.data.notes }
    });
    
    return res.json({ 
      ok: true, 
      from: transition.from, 
      to: transition.to,
      applicationId: params.data.id
    });
  } catch (err: any) {
    logger.error('Workflow transition failed', { err, userId: req.user?.id, path: req.path });
    
    if (err.message === 'forbidden') {
      return res.status(403).json({ error: 'forbidden', message: 'You do not have permission to perform this action in the current state' });
    }
    if (err.message === 'invalid_transition') {
      return res.status(400).json({ error: 'invalid_transition', message: 'This action is not available for the current application state' });
    }
    if (err.message === 'corrections_limit_exceeded') {
      return res.status(422).json({ error: 'corrections_limit_exceeded', message: 'This application has reached the maximum number of correction cycles allowed' });
    }
    if (err.message === 'precondition_failed') {
      // Check if it's because of missing offer
      try {
        const { applications: QApplications } = await import('../queries');
        const hasOffer = await QApplications.hasCompleteOffer(params.data.id);
        
        if (!hasOffer && body.data.action === 'make_offer') {
          return res.status(400).json({
            error: 'missing_offer_data',
            message: 'Cannot transition to OFFERED status without creating an offer first. Please use the Create Offer endpoint (POST /admin/applications/:id/offer).'
          });
        }
      } catch {
        // If check fails, return generic message
      }
      
      return res.status(422).json({ error: 'precondition_failed', message: 'The conditions for this transition have not been met' });
    }
    
    return res.status(500).json({ error: 'transition_failed' });
  }
});

/**
 * POST /admin/applications/:id/approve
 * Approve application with loan terms (combines approval and offer creation)
 */
router.post('/applications/:id/approve', requireAuth, requireRole('admin', 'ops'), requireApplicationAccess, idempotency(), async (req, res) => {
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
			expires_at: z.string().datetime().optional(),
		});
		
		const parsed = approvalSchema.safeParse(req.body);
		if (!parsed.success) {
			return res.status(400).json({ error: 'invalid_body', issues: parsed.error.issues });
		}
		
		const { interest_rate, monthly_payment, approved_amount, loan_term_months, notes, expires_at } = parsed.data;
		
		// Check application exists
		const { getApplicationForOffer, getApplicationTypeInfo } = await import('../queries/applications');
		const result = await getApplicationForOffer(applicationId);
		if (!result || result.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		
		const app = result[0];
		const typeInfo = await getApplicationTypeInfo(applicationId);
		const isAgentApplication = typeInfo && typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT';
		
		// Get user email for notifications
		const userRows = await QUsers.getUserById(app.user_id);
		const userEmail = userRows.length > 0 ? userRows[0].email : null;
		
		// Get product details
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

		// 1. Save loan terms to application_answers as offer_details.* fields
		const offerData = {
			approved_amount: approved_amount || 0,
			interest_rate,
			expires_at: expires_at ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
			...(isOverdraft ? {} : {
				loan_term_months: loan_term_months || 12,
				monthly_payment,
			}),
		};
		
		await QApplications.saveOfferToApplication(applicationId, offerData);
		
		// 2. Save admin notes if provided
		if (notes) {
			await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
		}
		
		// 3. Transition to APPROVED status using workflow engine, then auto-transition to OFFERED
		const { transitionWorkflow, attemptAutoTransition } = await import('../services/workflow');
		const transitionResult = await transitionWorkflow({
			productKey,
			applicationId,
			actorId: String(req.user!.id),
			actorRoles: req.user!.roles || [],
			to: 'APPROVED',
			// Snapshot loan terms at decision time so the approval report has
			// an immutable historical record independent of mutable application_answers.
			payload: {
				...(notes ? { notes } : {}),
				approved_amount: offerData.approved_amount,
				interest_rate: offerData.interest_rate,
				loan_term_months: offerData.loan_term_months,
				monthly_payment: offerData.monthly_payment,
			},
		});
		
		logger.info('Workflow transition result', { transitionResult, userId: req.user?.id });

		// Offer data was saved above — fire the has_offer auto-transition to move APPROVED → OFFERED
		await attemptAutoTransition(productKey, applicationId, String(req.user!.id), req.user!.roles || []);
		
		// 4. Send approval email with loan details
		if (userEmail) {
			try {
				const { sendApplicationApproved } = await import('../services/notificationsService');
				await sendApplicationApproved({
					email: userEmail,
					applicationId,
					productName,
					...(approved_amount ? { adminNotes: `Approved amount: N$ ${approved_amount.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` } : {}),
				});
				logger.info('Approval email sent', { userEmail, applicationId, userId: req.user?.id });
			} catch (emailErr) {
				logger.error('Failed to send approval email', { err: emailErr, userId: req.user?.id });
				// Don't fail the request if email fails
			}
		}
		
		// 5. Audit log
		const adminUserId = req.user?.id;
		await audit({
			actorId: String(adminUserId),
			action: 'application.approved',
			resourceType: 'application',
			resourceId: String(applicationId),
			applicationId: String(applicationId),
			ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
			meta: { interest_rate, monthly_payment, approved_amount, loan_term_months, notes },
		});
		
		return res.json({
			success: true,
			applicationId,
			newStatus: 'APPROVED',
			offer: offerData,
		});
	} catch (err) {
		logger.error('Approval failed', { err, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'approval_failed' });
	}
});

/**
 * POST /admin/applications/:id/offer
 * Create or update a loan offer for an application
 */
router.post('/applications/:id/offer', requireAuth, requireRole('admin', 'ops'), requireApplicationAccess, async (req, res) => {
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
			return res.status(400).json({ error: 'invalid_body', issues: parsed.error.issues });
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
		
		// Check application exists
		const { getApplicationForOffer, getApplicationTypeInfo } = await import('../queries/applications');
		const result = await getApplicationForOffer(applicationId);
		if (!result || result.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		
		const app = result[0];
		const typeInfo = await getApplicationTypeInfo(applicationId);
		const isAgentApplication = typeInfo && typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT'; // Will be false after migration
		
	const productKeyRows = await QProducts.getProductKeyById(app.product_id);
	if (!productKeyRows.length) {
		return res.status(404).json({ error: 'product_not_found' });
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
		const currentApp = await QApplications.getApplicationById(applicationId);
		const currentStatus = currentApp[0]?.status;
		
		// If in APPROVED, transition to OFFERED by target state (has_offer condition is now satisfied)
		if (currentStatus === 'APPROVED') {
			await transitionWorkflow({
				productKey,
				applicationId,
				actorId: String(req.user!.id),
				actorRoles: req.user!.roles || [],
				to: 'OFFERED'
			});
		} else if (currentStatus !== 'OFFERED') {
			// For other statuses, try direct transition
			await transitionWorkflow({
				productKey,
				applicationId,
				actorId: String(req.user!.id),
				actorRoles: req.user!.roles || [],
				to: 'OFFERED'
			});
		}
		// If already OFFERED, no transition needed
	} catch (transitionErr) {
		// Log the failure but don't block — offer data is already saved
		console.warn('[ADMIN] Workflow transition to OFFERED failed:', transitionErr);
	}
		
		// Get user email and product for notification
		// Need to fetch full app details for email
		let userEmail: string | undefined;
		let productName = 'Your Application';
		
		if (isAgentApplication) {
			const agentAppRows = await QApplications.getAgentApplicationFullWithIdentity(applicationId);
			if (agentAppRows.length > 0) {
				userEmail = agentAppRows[0].user_email || agentAppRows[0].email;
				productName = agentAppRows[0].product_name || 'Your Application';
			}
		} else {
			const regAppRows = await QApplications.getApplicationFullWithIdentity(applicationId);
			if (regAppRows.length > 0) {
				userEmail = regAppRows[0].user_email || regAppRows[0].email;
				productName = regAppRows[0].product_name || 'Your Application';
			}
		}
		
		const { shouldSuppressAgentClientEmail } = await import('../constants/agentEmailSuppression');
		const suppressOfferEmail = shouldSuppressAgentClientEmail(
			isAgentApplication ? 'AGENT' : 'USER',
			productKey,
			'OFFERED',
		);

		if (userEmail && !suppressOfferEmail) {
			// Send offer notification email
			try {
				const { sendOfferMade } = await import('../services/notificationsService');
				await sendOfferMade({
					email: userEmail,
					applicationId,
					productName,
					approvedAmount: `N$ ${approved_amount.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
				});
				logger.info('Offer email sent', { userEmail, applicationId, userId: req.user?.id });
			} catch (emailErr) {
				logger.error('Failed to send offer email', { err: emailErr, userId: req.user?.id });
				// Don't fail the request if email fails
			}
		} else if (suppressOfferEmail) {
			logger.info('Offer email suppressed for agent application', { applicationId, productKey, userId: req.user?.id });
		}
		
		// Audit log
		await audit({
			actorId: String(req.user?.id),
			action: 'application.offer.created',
			resourceType: 'application',
			resourceId: String(applicationId),
			applicationId: String(applicationId),
			meta: { approved_amount, interest_rate, loan_term_months, monthly_payment },
		});
		
		return res.json({
			success: true,
			offer: {
				approved_amount,
				interest_rate,
				loan_term_months,
				monthly_payment,
				expires_at,
			},
		});
	} catch (err) {
		logger.error('Create offer failed', { err, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'create_offer_failed' });
	}
});

/**
 * GET /admin/applications/:id/offer
 * Get loan offer details for an application
 */
router.get('/applications/:id/offer', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
	try {
		const applicationId = Number(req.params.id);
		if (isNaN(applicationId) || applicationId <= 0) {
			return res.status(400).json({ error: 'invalid_id' });
		}
		
		const offer = await QApplications.getOfferFromApplication(applicationId);
		if (!offer || !offer.approved_amount) {
			return res.status(404).json({ error: 'offer_not_found' });
		}
		
		return res.json({ offer });
	} catch (err) {
		logger.error('Get offer failed', { err, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'get_offer_failed' });
	}
});

// GET /admin/products/:id/settings/:key - Get a specific product setting
router.get('/products/:id/settings/:key', requireAuth, requireRole('admin'), async (req, res) => {
	try {
		const productId = Number(req.params.id);
	const settingKey = req.params.key;
	
	if (isNaN(productId) || productId <= 0) {
		return res.status(400).json({ error: 'invalid_product_id' });
	}
	
	if (!settingKey) {
		return res.status(400).json({ error: 'missing_setting_key' });
	}
	
	const { productSettings: QProductSettings } = await import('../queries');
	const result = await QProductSettings.getProductSetting(productId, settingKey);
		
		if (!result.length) {
			return res.json({ value: null });
		}
		
		return res.json({ 
			setting_key: result[0].setting_key,
			value: result[0].setting_value,
			updated_at: result[0].updated_at 
		});
	} catch (err) {
		logger.error('Get product setting failed', { err, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'get_setting_failed' });
	}
});

// PUT /admin/products/:id/settings/:key - Update or create a product setting
router.put('/products/:id/settings/:key', requireAuth, requireRole('admin'), async (req, res) => {
	try {
		const productId = Number(req.params.id);
		const settingKey = req.params.key;
		const { value } = req.body;
		
		if (isNaN(productId) || productId <= 0) {
			return res.status(400).json({ error: 'invalid_product_id' });
		}
		
		if (!settingKey) {
			return res.status(400).json({ error: 'missing_setting_key' });
		}
		
		if (value === undefined || value === null) {
			return res.status(400).json({ error: 'value_required' });
		}
		
		// Validate for credit_team_emails
		if (settingKey === 'credit_team_emails') {
			try {
				const emails = JSON.parse(value);
				if (!Array.isArray(emails)) {
					return res.status(400).json({ error: 'value_must_be_array' });
				}
				const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
				for (const email of emails) {
					if (typeof email !== 'string' || !emailRegex.test(email)) {
						return res.status(400).json({ error: 'invalid_email_format', invalid_email: email });
					}
				}
			} catch (err) {
				return res.status(400).json({ error: 'invalid_json', message: 'Value must be valid JSON' });
			}
		}
		
		const { productSettings: QProductSettings } = await import('../queries');
		await QProductSettings.upsertProductSetting(productId, settingKey, value);
		await audit({
			actorId: String(req.user!.id),
			action: 'product.setting.update',
			resourceType: 'product_setting',
			resourceId: String(productId),
			applicationId: null,
			ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
			meta: { requestId: req.id, productId, settingKey },
		});
		return res.json({ success: true, message: 'Setting updated successfully' });
	} catch (err) {
		logger.error('Update product setting failed', { err, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'update_setting_failed' });
	}
});

// GET /admin/products/:id/settings - Get all settings for a product
router.get('/products/:id/settings', requireAuth, requireRole('admin'), async (req, res) => {
	try {
		const productId = Number(req.params.id);
		
		if (isNaN(productId) || productId <= 0) {
			return res.status(400).json({ error: 'invalid_product_id' });
		}
		
		const { productSettings: QProductSettings } = await import('../queries');
		const settings = await QProductSettings.getAllProductSettings(productId);
		
		return res.json({ settings });
	} catch (err) {
		logger.error('Get all product settings failed', { err, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'get_settings_failed' });
  }
});

// ============================================
// User Restoration Endpoints
// ============================================

/**
 * GET /admin/deleted-users
 * Get list of deleted users with restoration metadata
 */
router.get('/deleted-users', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const deletedUsers = await QUsers.listDeletedUsers();
    
    res.json({ deletedUsers });
  } catch (error) {
    logger.error('Failed to fetch deleted users', { err: error, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'Failed to fetch deleted users' });
  }
});

/**
 * GET /admin/users/:userId/can-restore
 * Check if a deleted user can be restored
 */
router.get('/users/:userId/can-restore', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const userId = parseInt(req.params.userId || '0', 10);
    const result = await canRestoreUser(userId);
    res.json(result);
  } catch (error) {
    logger.error('Failed to check restoration eligibility', { err: error, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'Failed to check restoration eligibility' });
  }
});

/**
 * POST /admin/users/:userId/restore
 * Restore a deleted user by creating a new account
 */
router.post('/users/:userId/restore', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const userId = parseInt(req.params.userId || '0', 10);
    const adminUser = (req as any).user;
    const clientIp = String((req.headers['x-forwarded-for'] as string) || req.ip || 'unknown');
    
    // Check eligibility first
    const eligibility = await canRestoreUser(userId);
    if (!eligibility.canRestore) {
      return res.status(400).json({ 
        error: 'cannot_restore',
        message: eligibility.reason 
      });
    }
    
    const result = await restoreDeletedUser({
      deletedUserId: userId,
      restoredByUserId: adminUser.id,
      restoredByIp: clientIp,
    });
    
    res.json({
      success: true,
      message: `User restored successfully. New user ID: ${result.newUserId}`,
      newUserId: result.newUserId,
      email: result.email,
    });
  } catch (error: any) {
    logger.error('Failed to restore user', { err: error, userId: req.user?.id, targetUserId: req.params.userId, path: req.path });
    res.status(500).json({ 
      error: 'restoration_failed',
      message: error.message || 'Failed to restore user' 
    });
  }
});

// ============================================================================
// BULK USER UPLOAD
// ============================================================================

function generateRandomPassword(length: number): string {
  const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
  let password = '';
  for (let i = 0; i < length; i++) {
    password += charset.charAt(Math.floor(Math.random() * charset.length));
  }
  return password;
}

function generateUsername(email: string, existingUsernames: Set<string>): string {
  const baseUsername = email.split('@')[0] || email.substring(0, 20);
  let username = baseUsername;
  let counter = 1;
  while (existingUsernames.has(username)) {
    username = `${baseUsername}${counter}`;
    counter++;
  }
  existingUsernames.add(username);
  return username;
}

// GET /admin/users/:userId/detail — full user detail for admin user detail page
router.get('/users/:userId/detail', requireAuth, requireRole('admin', 'super_admin'), async (req, res) => {
  const userId = String(req.params.userId);
  try {
    const [userRows, capabilities] = await Promise.all([
      QUsers.getAdminUserDetail(userId),
      QAdminCapabilities.getCapabilityDetails(userId),
    ]);
    if (!userRows.length) return res.status(404).json({ error: 'user_not_found' });
    return res.json({ user: userRows[0], capabilities });
  } catch (err) {
    console.error('[admin] getUserDetail failed:', err);
    return res.status(500).json({ error: 'user_fetch_failed' });
  }
});

// GET /admin/users/bulk-upload/template — downloadable CSV template with dynamic agent profile columns
router.get('/users/bulk-upload/template', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const definitions = await QAgentProfiles.getFieldDefinitions(true);
    const profileKeys = definitions.map(d => d.field_key);

    const headers = ['email', 'role', 'firstName', 'lastName', 'cellPhone', ...profileKeys];
    const agentSample: Record<string, string> = {
      email: 'agent@nedbank.com.na',
      role: 'agent',
      firstName: 'John',
      lastName: 'Smith',
      cellPhone: '+264811234567',
    };
    for (const def of definitions) {
      if (def.field_type === 'dropdown' && def.options_category === 'yes_no') {
        agentSample[def.field_key] = 'yes';
      } else if (def.field_key === 'cc_number') {
        agentSample[def.field_key] = 'CC710673';
      } else if (def.field_key === 'branch') {
        agentSample[def.field_key] = '504';
      } else if (def.field_key === 'consultant_email') {
        agentSample[def.field_key] = 'agent@nedbank.com.na';
      } else if (def.field_key === 'consultant_phone') {
        agentSample[def.field_key] = '0811234567';
      } else if (def.field_key === 'consultant_name') {
        agentSample[def.field_key] = 'John Smith';
      } else if (def.field_key === 'namfisa_license') {
        agentSample[def.field_key] = 'LA12345';
      } else {
        agentSample[def.field_key] = '';
      }
    }

    const nonAgentSample: Record<string, string> = {
      email: 'user@example.com',
      role: 'user',
      firstName: '',
      lastName: '',
      cellPhone: '',
    };
    for (const key of profileKeys) {
      nonAgentSample[key] = '';
    }

    const escapeCSV = (val: string) => {
      if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return `"${val.replace(/"/g, '""')}"`;
      }
      return val;
    };

    const rows = [
      headers.map(escapeCSV).join(','),
      headers.map(h => escapeCSV(agentSample[h] || '')).join(','),
      headers.map(h => escapeCSV(nonAgentSample[h] || '')).join(','),
    ];

    const csv = rows.join('\r\n') + '\r\n';

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="bulk-upload-template.csv"');
    res.send(csv);
  } catch (err) {
    logger.error('Failed to generate bulk upload template', { err, userId: (req as any).user?.id });
    res.status(500).json({ error: 'template_generation_failed' });
  }
});

const bulkUploadUserSchema = z.object({
  email: z.string().email(),
  role: z.enum(['admin', 'agent', 'user', 'ops']),
  firstName: z.string().max(100).optional().nullable(),
  lastName: z.string().max(100).optional().nullable(),
  cellPhone: z.string().optional().nullable(),
  agentProfile: z.record(z.string(), z.string()).optional().nullable(),
});

const bulkUploadSchema = z.object({
  users: z.array(bulkUploadUserSchema).min(1).max(100),
});

// POST /admin/users/bulk-upload — create users in batch
router.post('/users/bulk-upload', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const parsed = bulkUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'invalid_body',
        details: parsed.error.issues,
      });
    }

    const { users } = parsed.data;
    const adminId = (req as any).user?.id ? Number((req as any).user.id) : null;

    const definitions = await QAgentProfiles.getFieldDefinitions(true);
    const validFieldKeys = new Set(definitions.map(d => d.field_key));

    const allUsernames = await QUsers.listAllUsernames();
    const existingUsernames = new Set<string>();
    for (const u of allUsernames) {
      if (u.username) existingUsernames.add(u.username);
    }

    const created: Array<{ email: string; userId: number }> = [];
    const skipped: Array<{ email: string; reason: string }> = [];
    const errors: Array<{ email: string; error: string }> = [];

    const baseUrl = env.FRONTEND_ORIGIN || 'http://localhost:3000';
    const now = new Date();

    for (const row of users) {
      const email = row.email.trim().toLowerCase();

      try {
        const existing = await QUsers.findUserIdByEmail(email);
        if (existing.length > 0) {
          skipped.push({ email, reason: 'Email already exists' });
          continue;
        }

        const tempPassword = generateRandomPassword(12);
        const passwordHash = await bcrypt.hash(tempPassword, 12);
        const username = generateUsername(email, existingUsernames);
        const rolesJson = JSON.stringify([row.role]);

        const userResult = await QUsers.insertUserRegistration({
          email,
          username,
          passwordHash,
          rolesJson,
          cellPhone: row.cellPhone || null,
          verificationToken: null,
          verificationExpiresAt: null,
          emailVerifiedAt: now,
          requiresPasswordChange: true,
          createdByAdminId: adminId,
          firstName: row.firstName || null,
          lastName: row.lastName || null,
        });

        const userId = Number(userResult[0]?.id);
        if (!userId) {
          throw new Error('Failed to get user ID after creation');
        }

        if (row.role === 'agent' && row.agentProfile) {
          const profileValues: Record<string, string | null> = {};
          for (const [key, value] of Object.entries(row.agentProfile)) {
            if (validFieldKeys.has(key) && value.trim() !== '') {
              profileValues[key] = value.trim();
            }
          }
          if (Object.keys(profileValues).length > 0) {
            await QAgentProfiles.bulkUpsertAgentProfileValues(userId, profileValues);
          }
        }

        created.push({ email, userId });

        try {
          const rendered = await renderPasswordReset({
            email,
            resetUrl: `${baseUrl}/login`,
            temporaryPassword: tempPassword,
          });
          await sendCustomEmail({
            to: email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
          });
        } catch (emailErr: any) {
          logger.warn('Bulk upload: welcome email failed', { email, error: emailErr.message });
        }

        await audit({
          actorId: String(adminId ?? 0),
          action: 'user.bulk_create',
          resourceType: 'user',
          resourceId: String(userId),
          ip: (req as any).clientIp || req.ip,
          meta: { email, role: row.role },
        });

      } catch (rowErr: any) {
        logger.error('Bulk upload: row failed', { email, error: rowErr.message });
        errors.push({ email, error: rowErr.message });
      }
    }

    res.status(200).json({
      created,
      skipped,
      errors,
      summary: {
        total: users.length,
        created: created.length,
        skipped: skipped.length,
        errors: errors.length,
      },
    });
  } catch (err: any) {
    logger.error('Bulk upload failed', { err, userId: (req as any).user?.id });
    res.status(500).json({ error: 'bulk_upload_failed', message: err.message });
  }
});

export default router;



// POST /admin/applications/:id/status { status }
router.post('/applications/:id/status', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ status: z.enum(['UNDER_REVIEW','APPROVED','CREDIT_DECLINED','OFFERED','CANCELLED']) }).safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    const { getApplicationProductInfo } = await import('../queries/applications');
    const result = await getApplicationProductInfo(params.data.id);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    const appRows = result;
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Try workflow transition first
    try {
      const prod = await QApplications.getProductKeySlugById(appRows[0].product_id);
      if (prod.length) {
        const { transitionWorkflow } = await import('../services/workflow');
        const { getApplicationTypeInfo } = await import('../queries/applications');
        const typeInfo = await getApplicationTypeInfo(params.data.id);
        const isAgentApplication = typeInfo && typeInfo.length > 0 && typeInfo[0].application_type === 'AGENT';
        await transitionWorkflow({
          productKey: String(prod[0].key_slug),
          applicationId: params.data.id,
          actorId: req.user!.id,
          actorRoles: req.user!.roles || [],
          to: body.data.status,
          isAgentApplication,
        });
        // Mirror status into answers for visibility (unified table)
        const val = JSON.stringify(body.data.status);
        await QApplicationAnswers.upsertApplicationAnswer(params.data.id, 'app.status', val);
        return res.json({ ok: true, status: body.data.status, via: 'workflow' });
      }
    } catch (wfErr: any) {
      if (String(wfErr?.message || '').includes('invalid_transition')) {
        // Fall through to direct update
      } else {
        console.warn('[WORKFLOW] Admin status via workflow failed:', wfErr);
      }
    }

    // Fallback: direct status update
    await QApplications.updateApplicationStatusByTable('applications', params.data.id, body.data.status);
    const val = JSON.stringify(body.data.status);
    await QApplicationAnswers.upsertApplicationAnswer(params.data.id, 'app.status', val);
    return res.json({ ok: true, status: body.data.status, via: 'direct' });
  } catch (err) {
    logger.error('Set application status failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'set_status_failed' });
  }
});

// POST /admin/applications/:id/retry-ocr { docKeys?, clearExisting? }
// Retry OCR processing and income verification for submitted applications
router.post('/applications/:id/retry-ocr', requireAuth, requireRole('admin', 'ops'), idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ 
    docKeys: z.array(z.string()).optional(),
    clearExisting: z.boolean().default(true)
  }).safeParse(req.body);
  
  if (!params.success || !body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error?.issues });
  }
  
  const applicationId = params.data.id;
  const { docKeys, clearExisting } = body.data;
  
  try {
    logger.info('Starting OCR retry', { applicationId, userId: req.user?.id });
    
    // 1. Validate application exists
    const { getApplicationWithStatus } = await import('../queries/applications');
    const result = await getApplicationWithStatus(applicationId);
    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // 2. Check if application is in valid state (SUBMITTED or later)
    const validStates = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'CREDIT_DECLINED', 'OFFERED', 'ACCEPTED', 'PROCESSING', 'FULFILLMENT', 'REFERRED'];
    if (!validStates.includes(result[0].status)) {
      return res.status(400).json({ 
        error: 'invalid_state',
        message: `Application must be in SUBMITTED or later state. Current state: ${result[0].status}`
      });
    }
    
    // 3. Check if OCR is enabled globally
    const { isOcrEnabled } = await import('../services/featureFlags');
    const ocrEnabled = await isOcrEnabled();
    
    if (!ocrEnabled) {
      return res.status(400).json({ 
        error: 'ocr_disabled',
        message: 'OCR processing is currently disabled in system settings'
      });
    }
    
    // 4. Check if product has OCR enabled
    const { getOcrEnabledDocuments } = await import('../services/documentOcrTrigger');
    const ocrInfo = await getOcrEnabledDocuments(applicationId);
    
    if (!ocrInfo.hasOcrEnabled) {
      return res.status(400).json({ 
        error: 'ocr_not_configured',
        message: `Product ${ocrInfo.productKey} does not have OCR enabled`
      });
    }
    
    // 5. Validate requested docKeys exist in form definition
    if (docKeys && docKeys.length > 0) {
      const validDocKeys = ocrInfo.documents.map(d => d.key);
      const invalidKeys = docKeys.filter(k => !validDocKeys.includes(k));
      if (invalidKeys.length > 0) {
        return res.status(400).json({ 
          error: 'invalid_doc_keys',
          message: `Invalid doc_keys: ${invalidKeys.join(', ')}. Valid keys: ${validDocKeys.join(', ')}`
        });
      }
    }
    
    // 6. Get current workflow state
    const workflowRows = await QWorkflow.getWorkflowCurrentStateByApplicationId(applicationId);
    const currentState: string = workflowRows[0]?.current_state ?? 'SUBMITTED';
    logger.debug('OCR retry current workflow state', { currentState, applicationId, userId: req.user?.id });

    // 7. Clear existing OCR results if requested
    let clearStats = { ocrCleared: 0, verificationsCleared: 0 };
    if (clearExisting) {
      const { clearExistingOcrResults } = await import('../services/documentOcrService');
      clearStats = await clearExistingOcrResults(applicationId, docKeys);
    }

    // 8. Trigger OCR processing (force all documents for manual retry)
    const { triggerDocumentOcr } = await import('../services/documentOcrTrigger');
    await triggerDocumentOcr(applicationId, currentState, true);
    
    // 9. Audit log
    await audit({
      actorId: req.user!.id,
      action: 'admin.ocr.retry',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {
        docKeys: docKeys || 'all',
        clearExisting,
        ocrCleared: clearStats.ocrCleared,
        verificationsCleared: clearStats.verificationsCleared,
        currentState
      }
    });
    
    logger.info('OCR retry completed', { applicationId, userId: req.user?.id });
    
    return res.json({
      success: true,
      message: 'OCR processing queued successfully',
      stats: {
        documentsQueued: ocrInfo.documents.length,
        ocrRecordsCleared: clearStats.ocrCleared,
        verificationsCleared: clearStats.verificationsCleared
      }
    });
    
  } catch (err) {
    logger.error('OCR retry failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ 
      error: 'retry_failed',
      message: err instanceof Error ? err.message : 'Unknown error'
    });
  }
});

// POST /admin/applications/:id/override-verification
// Override income verification flags and transition application to UNDER_REVIEW
router.post('/applications/:id/override-verification', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  
  if (!params.success) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  
  const applicationId = params.data.id;
  
  try {
    logger.info('Starting verification override', { applicationId, userId: req.user?.id });
    
    // Validate application exists
    const { getApplicationWithStatus } = await import('../queries/applications');
    const result = await getApplicationWithStatus(applicationId);
    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // Check if application is in PENDING_CORRECTION state
    const workflowRows = await QWorkflow.getWorkflowCurrentStateByApplicationId(applicationId);
    const currentState: string | null = workflowRows[0]?.current_state ?? null;
    
    if (currentState !== 'PENDING_CORRECTION') {
      return res.status(400).json({ 
        error: 'invalid_state',
        message: `Application must be in PENDING_CORRECTION state. Current state: ${currentState}`
      });
    }
    
    // Clear verification flag and update status
    const { upsertApplicationAnswer } = await import('../queries/applicationAnswers');
    await upsertApplicationAnswer(applicationId, 'verification.status', 'OVERRIDDEN');
    
    // Get product key for workflow transition
    const productQuery = await QApplications.getApplicationProductKeySlug(applicationId);
    const productKey = productQuery[0]?.key_slug || 'personal_loan';
    
    // Transition to UNDER_REVIEW
    const { transitionWorkflow } = await import('../services/workflow');
    await transitionWorkflow({
      productKey,
      applicationId,
      actorId: req.user!.id.toString(),
      actorRoles: req.user!.roles || [],
      action: 'start_review'
    });
    
    // Audit log
    await audit({
      actorId: String(req.user!.id),
      action: 'admin.verification.override',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {
        previousState: currentState,
        newState: 'UNDER_REVIEW',
        overrideReason: 'Admin override of income verification flags'
      }
    });
    
    logger.info('Verification override completed', { applicationId, userId: req.user?.id });
    
    return res.json({
      success: true,
      message: 'Verification flags overridden and application transitioned to UNDER_REVIEW'
    });
    
  } catch (err) {
    logger.error('Verification override failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ 
      error: 'override_failed',
      message: err instanceof Error ? err.message : 'Unknown error'
    });
  }
});

// GET /admin/applications?page=&size=&q=&status=
// Supports status filter: status=SUBMITTED,UNDER_REVIEW,APPROVED,REJECTED (comma-separated)
// If no status specified, returns all non-DRAFT applications
router.get('/applications', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 25)));
    const offset = (page - 1) * size;
    const searchQuery = typeof req.query.q === 'string' ? `%${req.query.q}%` : null;
    
    // Parse status filter (comma-separated string or single status)
    let statuses: string[] | null = null;
    if (typeof req.query.status === 'string' && req.query.status.trim()) {
      statuses = req.query.status.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    }

    // Get authorized product IDs for OPS users (undefined for admins = no restriction)
    const authorizedProductIds = req.authorizedProductIds;

    const [items, totalRows] = await Promise.all([
      QApplications.getApplicationsWithStatusFilter(statuses, searchQuery, offset, size, authorizedProductIds),
      QApplications.countApplicationsWithStatusFilter(statuses, searchQuery, authorizedProductIds),
    ]);
    const total = Number(totalRows[0]?.cnt || 0);
    const hasNext = offset + items.length < total;
    await audit({
      actorId: String(req.user!.id),
      action: 'applications.list',
      resourceType: 'applications',
      resourceId: 'list',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, page, size, total, statuses },
    });
    res.json({ items, page, size, total, hasNext, statuses: statuses || ['all non-DRAFT'] });
  } catch (err) {
    logger.error('Admin list applications failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'admin_list_applications_failed' });
  }
});

// GET /admin/applications/submitted?page=&size=&q=&status=&productKey=&agentId=&clientName=&fromDate=&toDate=
// Returns applications filtered by status, product, agent, client name, and date range
router.get('/applications/submitted', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 25)));
    const offset = (page - 1) * size;
    
    // Extract all filters - build object only with defined values to comply with exactOptionalPropertyTypes
    const filters: {
      searchQuery?: string | null;
      status?: string;
      productKey?: string;
      agentId?: string;
      clientName?: string;
      fromDate?: string;
      toDate?: string;
      authorizedProductIds?: string[];
    } = {};
    
    if (typeof req.query.q === 'string') filters.searchQuery = `%${req.query.q}%`;
    if (req.query.status) filters.status = req.query.status as string;
    if (req.query.productKey) filters.productKey = req.query.productKey as string;
    if (req.query.agentId) filters.agentId = req.query.agentId as string;
    if (req.query.clientName) filters.clientName = req.query.clientName as string;
    if (req.query.fromDate) filters.fromDate = req.query.fromDate as string;
    if (req.query.toDate) filters.toDate = req.query.toDate as string;
    
    // Add authorized product IDs for OPS users
    if (req.authorizedProductIds !== undefined) {
      filters.authorizedProductIds = req.authorizedProductIds;
    }

    const [items, totalRows] = await Promise.all([
      QApplications.getSubmittedApplicationsWithFilters(filters, offset, size),
      QApplications.countSubmittedApplicationsWithFilters(filters),
    ]);
    const total = Number(totalRows[0]?.cnt || 0);
    const hasNext = offset + items.length < total;
    await audit({
      actorId: String(req.user!.id),
      action: 'applications.submitted.list',
      resourceType: 'applications',
      resourceId: 'list',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, page, size, total },
    });
    res.json({ items, page, size, total, hasNext });
  } catch (err) {
    logger.error('Admin list submitted applications failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'admin_list_submitted_failed' });
  }
});

// GET /admin/applications/:id/full — answers, sections, documents (admin view)
router.get('/applications/:id/full', requireAuth, requireRole('admin', 'ops'), requireApplicationAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Try regular applications first
    let appRows = await QApplications.getApplicationFullWithIdentity(id);
    
    logger.debug(`ApplicationFull app ${id} regular query returned ${appRows.length} rows`, { userId: req.user?.id });

    let isAgentApplication = false;
    let answersTable = 'application_answers';
    let sectionsTable = 'application_section_answers';

    if (!appRows.length) {
      // Try agent applications
      appRows = await QApplications.getAgentApplicationFullWithIdentity(id);
      
      // eslint-disable-next-line no-console
      logger.debug(`ApplicationFull app ${id} agent query returned ${appRows.length} rows`, { userId: req.user?.id });

      if (appRows.length) {
        isAgentApplication = true;
        answersTable = 'application_answers';
        sectionsTable = 'application_section_answers';
      }
    }

    if (!appRows.length) {
      // eslint-disable-next-line no-console
      logger.debug(`ApplicationFull app ${id} not found in either table`, { userId: req.user?.id });
      return res.status(404).json({ error: 'application_not_found' });
    }

    logger.debug(`ApplicationFull app ${id} found`, { userId: req.user?.id });

    const { answers, sections, documents } = await QApplications.getApplicationFullData(answersTable, sectionsTable, id, isAgentApplication);
    
    // Fetch addresses, employment, and KYC documents for the user
    const userId = appRows[0].user_id;
    const [addresses, employment, kycDocumentsRaw] = await Promise.all([
      userId ? QAddresses.getAddressesByUserId(userId) : Promise.resolve([]),
      userId ? QEmploymentDetails.getEmploymentDetailsByUserId(userId).then(r => r ? [r] : []) : Promise.resolve([]),
      userId ? QKycDocuments.getUserKycDocuments(userId) : Promise.resolve([]),
    ]);
    
    // Parse and format KYC documents
    const kycDocuments = (kycDocumentsRaw as any[]).map((doc: any) => ({
      id: doc.id,
      docKey: doc.doc_key,
      mimeType: doc.mime_type,
      sizeBytes: doc.size_bytes,
      createdAt: doc.created_at,
      capture: doc.capture_metadata ? JSON.parse(doc.capture_metadata) : null
    }));
    
    // Resolve corrections limit so the admin UI can show count/limit chip
    const { getIntegrationConfig } = await import('../services/integrationConfig');
    const correctionsLimitRaw = await getIntegrationConfig('max_correction_cycles', 3);
    const correctionsLimitParsed = Number(correctionsLimitRaw);
    const correctionsLimit = Number.isFinite(correctionsLimitParsed) && correctionsLimitParsed > 0
      ? correctionsLimitParsed
      : 3;

    // Add addresses and employment to application object
    const applicationWithExtras = {
      ...appRows[0],
      correctionCount: Number(appRows[0].correction_count ?? 0),
      correctionsLimit,
      user: {
        addresses: addresses || [],
        employment: employment[0] || null,
      }
    };
    
    await audit({
      actorId: String(req.user!.id),
      action: 'application.full.view',
      resourceType: 'application',
      resourceId: String(req.params.id),
      applicationId: String(req.params.id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    res.json({ application: applicationWithExtras, answers, sections, documents, kycDocuments });
  } catch (err) {
    // eslint-disable-next-line no-console
    logger.error('ApplicationFull error', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'admin_application_full_failed' });
  }
});

// GET /admin/applications/:id/export/funeral-cover-csv - Export funeral cover application as CSV
router.get('/applications/:id/export/funeral-cover-csv', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    if (!Number.isFinite(applicationId)) {
      return res.status(400).json({ error: 'invalid_application_id' });
    }

    // Fetch full application data
    const { getApplicationProductInfo } = await import('../queries/applications');
    const result = await getApplicationProductInfo(applicationId);
    
    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }

    // ✅ PRODUCT ACCESS CHECK - OPS users can only export applications for authorized products
    const userRoles = req.user?.roles || [];
    const isOps = userRoles.includes('ops');
    if (isOps && req.user?.id) {
      const authorizedProductIds = await QUserProductAccess.getAuthorizedProductIds(req.user.id);
      const productIdStr = String(result[0].product_id);
      if (!authorizedProductIds.includes(productIdStr)) {
        return res.status(403).json({ 
          error: 'product_access_denied',
          message: 'You do not have access to export applications for this product'
        });
      }
    }

    // Get product key
    const prod = await QApplications.getProductKeySlugById(result[0].product_id);
    if (!prod.length) {
      return res.status(404).json({ error: 'product_not_found' });
    }
    const productKey = String(prod[0].key_slug);

    // Check if it's a funeral cover application
    if (productKey !== 'funeral_cover') {
      return res.status(400).json({ 
        error: 'invalid_product', 
        message: 'This endpoint only supports funeral cover applications',
        productKey
      });
    }

    // Always use unified tables (agent tables are deprecated)
    const answersTable = 'application_answers';
    const sectionsTable = 'application_section_answers';
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const { answers: answerRows, sections: sectionRows, documents } = await QApplications.getApplicationFullData(answersTable, sectionsTable, applicationId);
    // Note: Transform from array format expected by getApplicationFullData
    const answers = answerRows;
    const sections = sectionRows;
    
    // Build answers object
    const answersMap: Record<string, any> = {};
    for (const ans of answers) {
      try {
        answersMap[ans.field_key] = JSON.parse(ans.field_value);
      } catch {
        answersMap[ans.field_key] = ans.field_value;
      }
    }
    
    // Add sections to answers
    for (const sec of sections) {
      try {
        answersMap[sec.section_key] = JSON.parse(sec.section_data);
      } catch {
        answersMap[sec.section_key] = sec.section_data;
      }
    }
    
    // Fetch application with joined identity data (same as bulk export)
    const appRows = await QApplications.getApplicationFullWithIdentity(applicationId);
    
    if (!appRows || appRows.length === 0) {
      return res.status(404).json({ error: 'application_not_found_with_identity' });
    }
    
    const appRow = appRows[0];
    const userId = appRow.user_id;
    
    // Fetch addresses, employment and contact_details cell number in parallel
    const { contactDetails: QContactDetails } = await import('../queries');
    const [addresses, employment, contactDetailsRows] = await Promise.all([
      userId ? QAddresses.getAddressesByUserId(userId) : Promise.resolve([]),
      userId ? QEmploymentDetails.getEmploymentDetailsByUserId(Number(userId)).then(r => r ? [r] : []) : Promise.resolve([]),
      userId ? QContactDetails.getContactDetailsByUserId(userId) : Promise.resolve([]),
    ]);

    // Build cell number: prefer contact_details (mobile_country_code + mobile_number), fall back to users.cell_phone
    const cdRow = contactDetailsRows[0];
    const contactCell = (cdRow?.mobile_country_code && cdRow?.mobile_number)
      ? `${cdRow.mobile_country_code}${cdRow.mobile_number}`
      : (appRow.user_cell_phone || '');

    // Get contact details from the joined query + contact_details cell
    const contact = appRow.user_email || contactCell ? [{
      email: appRow.user_email,
      mobile_number: contactCell
    }] : [];
    
    // Build identity object from joined query fields
    const identity = appRow.first_name ? [{
      first_name: appRow.first_name,
      last_name: appRow.last_name,
      middle_name: appRow.middle_name,
      id_number: appRow.id_number,
      id_type: appRow.id_type,
      date_of_birth: appRow.date_of_birth,
      sex: appRow.sex,
      nationality: appRow.nationality,
      title: appRow.title
    }] : [];
    
    // Convert flat dot-notation keys to nested structure for transformer
    const nestedAnswers = convertDotNotationToNested(answersMap);
    
    const appData = {
      application_id: appRow.id,
      user_id: userId,
      product_key: appRow.product_key,
      status: appRow.status,
      submitted_at: appRow.submitted_at,
      created_at: appRow.created_at,
      answers: nestedAnswers,
      documents: documents || [],
      applicant: {
        identity: identity[0] || null,
        contact: contact[0] || null,
        address: addresses || [],
        employment: employment[0] || null
      }
    };

    // Fetch branch lookup map for converting branch codes to names
    const { dropdownValues: QDropdownValues } = await import('../queries');
    const branchLookup = await QDropdownValues.getDropdownValueMapByCategory('bank_branch');
    
    // Optional planType query param: 'standard' | 'extended' (omit for auto-detect)
    const exportPlanType = req.query.planType as string | undefined;

    // Transform to CSV
    const { transformFuneralCoverToCSV } = await import('../services/funeralCoverExportTransformer');
    const { csvContent, filename } = await transformFuneralCoverToCSV(appData, branchLookup, exportPlanType);
    
    // Set headers for CSV download
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    
    // Return CSV
    res.send(csvContent);
  } catch (err: any) {
    // eslint-disable-next-line no-console
    logger.error('Funeral cover CSV export failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'export_failed', message: err.message });
  }
});

// POST /admin/forms/:product/upsert { jsonSchema, version?, activate? }
router.post('/forms/:product/upsert', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const productKey = String(req.params.product || '').trim();
  const schema = z.object({ jsonSchema: z.record(z.string(), z.unknown()), version: z.number().int().positive().optional(), activate: z.boolean().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !productKey) return res.status(400).json({ error: 'invalid_request', details: parsed.error?.format?.() });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const prod = await QProducts.getProductIdByKey(productKey);
    if (!prod.length) return res.status(404).json({ error: 'product_not_found' });
    const productId = Number(prod[0].id);
    let version: number = parsed.data.version || 0;
    if (!version || version <= 0) {
      version = await QForms.getNextFormVersion(productId);
    }
    const isActive = parsed.data.activate ? 1 : 0;
    // Check if form definition already exists
    const existing = await QForms.checkFormDefinitionExists(productId, version);
    
    if (existing.length > 0) {
      // Update existing
      await QForms.updateFormDefinition(productId, version, JSON.stringify(parsed.data.jsonSchema));
    } else {
      // Insert new
      await QForms.insertFormDefinition(productId, version, JSON.stringify(parsed.data.jsonSchema), isActive);
    }
    if (isActive) {
      await QForms.toggleFormDefinitionActive(productId, version, false); // Deactivate others
      await QForms.toggleFormDefinitionActive(productId, version, true); // Activate this one
    }
    return res.status(201).json({ productKey, version, active: !!isActive });
  } catch (err) {
    logger.error('Form upsert failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'form_upsert_failed' });
  }
});

// POST /admin/downloads/application-document { applicationDocumentId, ttlSec }
router.post('/downloads/application-document', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const body = z.object({ applicationDocumentId: z.coerce.number().int().positive(), ttlSec: z.coerce.number().int().min(30).max(86400).default(600) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get document with product_id for authorization check
    const docWithProduct = await QDocuments.getApplicationDocumentWithProductId(body.data.applicationDocumentId);
    if (!docWithProduct.length) return res.status(404).json({ error: 'document_not_found' });
    
    const doc = docWithProduct[0];
    if (!doc) return res.status(404).json({ error: 'document_not_found' });
    
    // Check product access for OPS users
    const currentUser = req.user;
    if (currentUser && currentUser.id) {
      const userRoles = currentUser.roles || [];
      if (userRoles.includes('ops') && !userRoles.includes('admin')) {
        const hasAccess = await QUserProductAccess.hasProductAccess(currentUser.id, doc.product_id);
        if (!hasAccess) {
          return res.status(403).json({ error: 'access_denied', message: 'You do not have permission to access documents for this product' });
        }
      }
    }
    
    const exp = Math.floor(Date.now() / 1000) + body.data.ttlSec;
    const payload = `kind=appdoc&id=${body.data.applicationDocumentId}&exp=${exp}`;
    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const token = `${payload}&sig=${sig}`;
    const encodedToken = Buffer.from(token).toString('base64url');
    const url = `/api/downloads/${encodedToken}`;
    return res.json({ url, expiresAt: new Date(exp * 1000).toISOString() });
  } catch (err) {
    logger.error('Issue application download link failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'issue_download_link_failed' });
  }
});

// POST /admin/downloads/kyc-document { kycDocumentId, ttlSec }
router.post('/downloads/kyc-document', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const body = z.object({ kycDocumentId: z.coerce.number().int().positive(), ttlSec: z.coerce.number().int().min(30).max(86400).default(600) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const doc = await QKycDocuments.checkKycDocumentExists(body.data.kycDocumentId);
    if (!doc.length) return res.status(404).json({ error: 'document_not_found' });
    const exp = Math.floor(Date.now() / 1000) + body.data.ttlSec;
    const payload = `kind=kycdoc&id=${body.data.kycDocumentId}&exp=${exp}`;
    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const token = `${payload}&sig=${sig}`;
    const encodedToken = Buffer.from(token).toString('base64url');
    const url = `/api/downloads/${encodedToken}`;
    return res.json({ url, expiresAt: new Date(exp * 1000).toISOString() });
  } catch (err) {
    logger.error('Issue KYC download link failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'issue_download_link_failed' });
  }
});

// GET /admin/users/unverified/stats - Get statistics about unverified users
router.get('/users/unverified/stats', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const stats = await getUnverifiedUserStats();
    return res.json(stats);
  } catch (err) {
    logger.error('Get unverified user stats failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_stats_failed' });
  }
});

// POST /admin/users/unverified/cleanup - Manually trigger cleanup of unverified users
router.post('/users/unverified/cleanup', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const result = await cleanupUnverifiedUsers();
    
    return res.json({
      success: true,
      deletedCount: result.deletedCount,
      deletedUsers: result.deletedUsers,
      errors: result.errors,
      message: `Successfully deleted ${result.deletedCount} unverified users older than 24 hours`
    });
  } catch (err) {
    logger.error('Manual cleanup failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'cleanup_failed' });
  }
});

// GET /admin/applications/products - Get list of products with submitted applications
router.get('/applications/products', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const products = await QProducts.getProductsWithSubmittedApplications();
    res.json({ products });
  } catch (err) {
    logger.error('Get products for export failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'failed_to_fetch_products' });
  }
});

// GET /admin/applications/export/csv-zip - Export all products as separate CSVs in ZIP
router.get('/applications/export/csv-zip', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const archiver = require('archiver');
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get all products with applications
    let products = await QProducts.getProductsWithApplicationsForExport();
    
    // ✅ PRODUCT ACCESS CHECK - OPS users can only export authorized products
    const userRoles = req.user?.roles || [];
    const isOps = userRoles.includes('ops');
    if (isOps && req.user?.id) {
      const authorizedProductIds = await QUserProductAccess.getAuthorizedProductIds(req.user.id);
      products = products.filter((p: any) => authorizedProductIds.includes(String(p.id)));
    }
    
    if (products.length === 0) {
      return res.status(404).json({ error: 'no_applications_found' });
    }

    // Set headers for ZIP download
    const timestamp = new Date().toISOString().split('T')[0];
    const filename = `applications_all_products_${timestamp}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    // Create ZIP archive
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.pipe(res);

    // Generate CSV for each product and add to ZIP
    for (const product of products) {
      const { applications, columns } = await fetchAllApplicationsForExport(product.key_slug);
      
      if (applications.length > 0) {
        const csv = applicationsToCSV(applications, columns);
        const csvFilename = `${product.key_slug}_${timestamp}.csv`;
        archive.append(csv, { name: csvFilename });
        
        // Add documents for each application
        for (const app of applications) {
          const appId = Number(app.id);
          if (!appId || isNaN(appId)) continue; // Skip invalid IDs
          
          const appFolderName = `${product.key_slug}/${appId}`;
          
          // Determine if this is an agent application (has client_id but no user_id)
          const isAgentApplication = !!(app as any).client_id && !(app as any).user_id;
          
          // Fetch documents from database with file content (use correct table)
          const docs = await QDocuments.getApplicationDocumentsWithContent(appId, isAgentApplication);
          
          for (const doc of docs) {
            if (doc.file_content) {
              const filename = doc.file_path || `${doc.doc_key}.${getExtensionFromMimeType(doc.mime_type)}`;
              archive.append(doc.file_content, { 
                name: `${appFolderName}/${filename}` 
              });
            }
          }
          
          // Also include KYC certificate if available (need to get user_id from app)
          const userIdQuery = (app as any).user_id || (app as any).client_id ? 
            [(app as any).user_id || (app as any).client_id] : 
            await QApplications.getUserIdFromApplication(appId);
          
          if (userIdQuery && userIdQuery.length > 0) {
            const userId = (app as any).user_id || (app as any).client_id || userIdQuery[0].user_id || userIdQuery[0].client_id;
            
            const kycDocs = await QKycDocuments.getKycDocumentsWithContent(userId, 'kyc_certificate');
            
            for (const kycDoc of kycDocs) {
              if (kycDoc.file_content) {
                const kycFilename = kycDoc.file_name || 'KYC_Certificate.pdf';
                archive.append(kycDoc.file_content, {
                  name: `${appFolderName}/${kycFilename}`
                });
              }
            }
          }
        }
      }
    }

    await archive.finalize();
  } catch (err) {
    logger.error('ZIP export failed', { err, userId: req.user?.id, path: req.path });
    if (!res.headersSent) {
      res.status(500).json({ error: 'export_failed' });
    }
  }
});

// GET /admin/applications/export/csv - Export submitted applications to CSV
// Only includes: SUBMITTED, UNDER_REVIEW, APPROVED, REJECTED, PENDING_DOCUMENTS, PENDING_INFORMATION
router.get('/applications/export/csv', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    // Optional filters
    const productKey = req.query.product as string | undefined;
    const agentId = req.query.agentId as string | undefined;
    const fromDate = req.query.fromDate as string | undefined;
    const toDate = req.query.toDate as string | undefined;
    const planType = req.query.planType as string | undefined;

    // ✅ PRODUCT ACCESS CHECK - OPS users can only export authorized products
    const userRoles = req.user?.roles || [];
    const isOps = userRoles.includes('ops');
    let authorizedProductIds: string[] = [];
    if (isOps && req.user?.id) {
      authorizedProductIds = await QUserProductAccess.getAuthorizedProductIds(req.user.id);
      
      // If productKey filter is provided, check if user has access
      if (productKey) {
        const product = await QProducts.getProductByKey(productKey);
        if (product && product.length > 0 && !authorizedProductIds.includes(String(product[0].id))) {
          return res.status(403).json({ 
            error: 'product_access_denied',
            message: 'You do not have access to export applications for this product'
          });
        }
      }
    }

    // Special handling for funeral_cover - use specialized transformer
    if (productKey === 'funeral_cover') {
      const { transformFuneralCoverToRows } = await import('../services/funeralCoverExportTransformer');
      const { createObjectCsvStringifier } = await import('csv-writer');
      const { identities: QIdentities } = await import('../queries');
      const { contactDetails: QContactDetails } = await import('../queries');
      const { addresses: QAddresses } = await import('../queries');
      const { employmentDetails: QEmployment } = await import('../queries');
      const { dropdownValues: QDropdownValues } = await import('../queries');
      
      // Fetch branch lookup map (code -> label) from dropdown_values table
      logger.debug('CSV_EXPORT: Fetching branch lookup map', { userId: req.user?.id });
      const branchLookup = await QDropdownValues.getDropdownValueMapByCategory('bank_branch');
      logger.debug(`CSV_EXPORT: Loaded ${branchLookup.size} bank branches`, { userId: req.user?.id });
      
      const { applications } = await fetchAllApplicationsForExport(productKey, agentId, fromDate, toDate);
      
      if (applications.length === 0) {
        const dateRange = fromDate && toDate 
          ? ` between ${fromDate} and ${toDate}`
          : fromDate 
          ? ` from ${fromDate} onwards`
          : toDate 
          ? ` up to ${toDate}`
          : '';
        return res.status(404).json({ 
          error: 'no_applications_found',
          message: `No funeral cover applications found${dateRange}. Try adjusting your date range or filters.`
        });
      }
      
      logger.info(`CSV_EXPORT: Processing ${applications.length} funeral cover applications`, { userId: req.user?.id });
      
      // Transform each application and collect all rows
      const allRows: any[] = [];
      let headers: any[] = [];
      let totalPolicies = 0;
      
      for (const app of applications) {
        try {
          // Fetch full application data with joined identity (same as /admin/applications/:id/full endpoint)
          const appRows = await QApplications.getApplicationFullWithIdentity(Number(app.id));
          
          if (!appRows || appRows.length === 0) {
            logger.warn(`CSV_EXPORT: Application ${app.id} not found, skipping`, { userId: req.user?.id });
            continue;
          }
          
          const appRow = appRows[0];
          const userId = appRow.user_id;
          
          const answersTable = 'application_answers';
          const sectionsTable = 'application_section_answers';
          
          if (!AppDataSource.isInitialized) await AppDataSource.initialize();
          
          const { answers: answerRows, sections: sectionRows, documents } = await QApplications.getApplicationFullData(answersTable, sectionsTable, Number(app.id));
          
          // Build answers object
          const answersMap: Record<string, any> = {};
          for (const ans of answerRows) {
            try {
              answersMap[ans.field_key] = JSON.parse(ans.field_value);
            } catch {
              answersMap[ans.field_key] = ans.field_value;
            }
          }
          
          // Add sections to answers
          for (const sec of sectionRows) {
            try {
              answersMap[sec.section_key] = JSON.parse(sec.section_data);
            } catch {
              answersMap[sec.section_key] = sec.section_data;
            }
          }
          
          // Fetch addresses, employment and contact_details cell number in parallel
          const { contactDetails: QContactDetailsBulk } = await import('../queries');
          const [addresses, employment, bulkContactDetailsRows] = await Promise.all([
            userId ? QAddresses.getAddressesByUserId(userId) : Promise.resolve([]),
            userId ? QEmployment.getEmploymentDetailsByUserId(Number(userId)).then(r => r ? [r] : []) : Promise.resolve([]),
            userId ? QContactDetailsBulk.getContactDetailsByUserId(userId) : Promise.resolve([]),
          ]);

          // Build cell number: prefer contact_details, fall back to users.cell_phone
          const bulkCdRow = bulkContactDetailsRows[0];
          const bulkContactCell = (bulkCdRow?.mobile_country_code && bulkCdRow?.mobile_number)
            ? `${bulkCdRow.mobile_country_code}${bulkCdRow.mobile_number}`
            : (appRow.user_cell_phone || '');

          // Get contact details from the joined query + contact_details cell
          const contact = appRow.user_email || bulkContactCell ? [{
            email: appRow.user_email,
            mobile_number: bulkContactCell
          }] : [];
          
          // Build identity object from joined query fields
          const identity = appRow.first_name ? [{
            first_name: appRow.first_name,
            last_name: appRow.last_name,
            middle_name: appRow.middle_name,
            id_number: appRow.id_number,
            id_type: appRow.id_type,
            date_of_birth: appRow.date_of_birth,
            sex: appRow.sex,
            nationality: appRow.nationality,
            title: appRow.title
          }] : [];
          
          // Convert flat dot-notation keys to nested structure for transformer
          const nestedAnswers = convertDotNotationToNested(answersMap);
          
          const appData = {
            application_id: appRow.id,
            user_id: userId,
            product_key: appRow.product_key,
            status: appRow.status,
            submitted_at: appRow.submitted_at,
            created_at: appRow.created_at,
            answers: nestedAnswers,
            documents: documents || [],
            applicant: {
              identity: identity[0] || null,
              contact: contact[0] || null,
              address: addresses || [],
              employment: employment[0] || null
            }
          };
          
          // Filter by policy content, not the app-level extended_plan flag.
          // This ensures mixed applications (standard + extended policies) appear in both exports.
          const appPolicies: any[] = nestedAnswers.generated_policies ?? [];
          const hasStandardPolicies = appPolicies.some((p: any) => p.plan_type !== 'Extended');
          const hasExtendedPolicies = appPolicies.some((p: any) => p.plan_type === 'Extended');

          if (planType === 'extended' && !hasExtendedPolicies) {
            logger.debug(`CSV_EXPORT: Skipping app ${app.id}: No extended policies`, { userId: req.user?.id });
            continue;
          } else if (planType !== 'extended' && !hasStandardPolicies) {
            logger.debug(`CSV_EXPORT: Skipping app ${app.id}: No standard policies`, { userId: req.user?.id });
            continue;
          }
          
          // Transform this application to rows — pass planType so only matching policies are included
          const exportPlanType = planType === 'extended' ? 'extended' : 'standard';
          const { rows, headers: h } = await transformFuneralCoverToRows(appData, branchLookup, exportPlanType);
          if (headers.length === 0) headers = h;
          allRows.push(...rows); // Each app may have multiple policies (rows)
          totalPolicies += rows.length;
          logger.debug(`CSV_EXPORT App ${app.id}: ${rows.length} policies`, { userId: req.user?.id });
        } catch (appError: any) {
          logger.warn(`CSV_EXPORT: Skipping app ${app.id}: ${appError.message}`, { userId: req.user?.id });
          // Continue with other applications
        }
      }
      
      if (allRows.length === 0) {
        return res.status(404).json({ 
          error: 'no_policies_found',
          message: 'No policies found in funeral cover applications'
        });
      }
      
      logger.debug(`CSV_EXPORT Total rows for CSV: ${allRows.length} from ${applications.length} applications`, { userId: req.user?.id });
      
      // Generate CSV
      const csvStringifier = createObjectCsvStringifier({ header: headers });
      const csv = '\uFEFF' + csvStringifier.getHeaderString() + csvStringifier.stringifyRecords(allRows);
      
      // Return CSV
      const timestamp = new Date().toISOString().split('T')[0];
      const planTypeSuffix = planType === 'extended' ? '_Extended' : '_Standard';
      const filename = agentId 
        ? `agent_${agentId}_funeral_cover${planTypeSuffix}_${timestamp}.csv`
        : `funeral_cover${planTypeSuffix}_${timestamp}.csv`;
      
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Product-Name', 'Funeral Cover');
      res.setHeader('X-Total-Records', allRows.length.toString());
      res.setHeader('X-Total-Applications', applications.length.toString());
      
      logger.info(`CSV_EXPORT: Funeral cover export complete: ${filename}`, { userId: req.user?.id });
      return res.send(csv);
    }

    // Generic export for other products
    let { applications, columns, productName } = await fetchAllApplicationsForExport(productKey, agentId, fromDate, toDate);

    // ✅ PRODUCT ACCESS FILTER - For OPS users, filter applications by authorized products
    if (isOps && authorizedProductIds.length > 0 && !productKey) {
      // No specific product filter, so filter all applications by authorized products
      applications = applications.filter((app: any) => {
        const appProductId = String(app.product_id || app.productId);
        return authorizedProductIds.includes(appProductId);
      });
    }

    if (applications.length === 0) {
      const dateRange = fromDate && toDate 
        ? ` submitted between ${fromDate} and ${toDate}`
        : fromDate 
        ? ` submitted from ${fromDate} onwards`
        : toDate 
        ? ` submitted up to ${toDate}`
        : '';
      return res.status(404).json({ 
        error: 'no_applications_found',
        message: productKey 
          ? `No ${productKey.replace(/_/g, ' ')} applications found${dateRange}. Try adjusting your filters.`
          : `No applications found${dateRange}`
      });
    }

    // Generate CSV
    const csv = applicationsToCSV(applications, columns);

    // Set headers for CSV download
    const timestamp = new Date().toISOString().split('T')[0];
    let filename = `applications_${timestamp}.csv`;
    if (productKey) filename = `${productKey}_${timestamp}.csv`;
    if (agentId) filename = `agent_${agentId}_${filename}`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Product-Name', productName);
    res.setHeader('X-Total-Records', applications.length.toString());

    return res.send(csv);
  } catch (error) {
    logger.error('Error exporting applications to CSV', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'export_failed' });
  }
});

// GET /admin/products/visibility - List all products with visibility settings
router.get('/products/visibility', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    // Get all products with visibility info (no filters - show all)
    const products = await QProducts.listProducts({});
    
    res.json({ products });
  } catch (err) {
    logger.error('Failed to fetch product visibility', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'fetch_failed' });
  }
});

// GET /admin/products/notification-settings - List all products with notification settings
router.get('/products/notification-settings', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const products = await QProducts.listProducts({});
    const { productSettings: QProductSettings } = await import('../queries');
    const settingsRows = await QProductSettings.getMultipleSettingsForAllProducts([
      'backoffice_submission_enabled',
      'backoffice_submission_emails',
      'credit_team_emails',
    ]);

    const settingsMap: Record<number, Record<string, string>> = {};
    for (const row of settingsRows) {
      const pid = Number(row.product_id);
      if (!settingsMap[pid]) settingsMap[pid] = {};
      settingsMap[pid][row.setting_key] = row.setting_value;
    }

    const result = products.map((p: any) => {
      const s = settingsMap[Number(p.id)] || {};
      return {
        id: p.id,
        name: p.name,
        product_key: p.key_slug || p.product_key,
        backoffice_submission_enabled: s['backoffice_submission_enabled'] === 'true',
        backoffice_submission_emails: s['backoffice_submission_emails'] ? JSON.parse(s['backoffice_submission_emails']) : [],
        credit_team_emails: s['credit_team_emails'] ? JSON.parse(s['credit_team_emails']) : [],
      };
    });

    res.json({ products: result });
  } catch (err) {
    logger.error('Failed to fetch product notification settings', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'fetch_failed' });
  }
});

// PATCH /admin/products/:id/visibility - Update product visibility
router.patch('/products/:id/visibility', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const productId = Number(req.params.id);
    if (!productId) {
      return res.status(400).json({ error: 'invalid_product_id' });
    }
    
    const bodySchema = z.object({
      target_audience: z.enum(['user', 'agent', 'both']),
      show_in_listing: z.boolean().optional(),
      is_active: z.boolean().optional(),
    });
    
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ 
        error: 'validation_failed', 
        details: parsed.error.format() 
      });
    }
    
    const { target_audience, show_in_listing, is_active } = parsed.data;

    const visibilityFields: Parameters<typeof QProducts.updateProductVisibility>[1] = { targetAudience: target_audience };
    if (show_in_listing !== undefined) visibilityFields.showInListing = show_in_listing;
    if (is_active !== undefined) visibilityFields.isActive = is_active;
    await QProducts.updateProductVisibility(productId, visibilityFields);
    
    // Audit log
    await audit({
      actorId: String(req.user!.id),
      action: 'product.visibility.updated',
      resourceType: 'product',
      resourceId: String(productId),
      ip: (req as any).clientIp || req.ip,
      meta: { target_audience, show_in_listing, is_active },
    });
    
    res.json({ success: true });
  } catch (err) {
    logger.error('Failed to update product visibility', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'update_failed' });
  }
});

