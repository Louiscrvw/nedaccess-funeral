import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';
import { checkProfileCompleteness } from '../services/profileCompletenessService';

/**
 * Middleware to require complete profile for application submissions
 * 
 * This is a stricter version of profile completeness checking that also verifies KYC status.
 * It ensures users have:
 * - Passed KYC verification
 * - Completed all required profile sections (identity, contact, address, employment)
 * - Have a cell phone number
 * 
 * NOTE: Test forms (product keys starting with 'test_') are exempt from profile completion
 * requirements to allow development/testing without full profile setup.
 */
export async function requireProfileComplete(req: Request, res: Response, next: NextFunction) {
  try {
    const applicationId = Number(req.params.id || req.params.applicationId);
    if (!applicationId) return res.status(400).json({ error: 'applicationId_required' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // First, check if this is a test form - exempt from profile requirements
    // Also get user_id in same query to avoid redundant queries
    let appWithProduct = await AppDataSource.query(
      `SELECT TOP 1 a.user_id, p.key_slug as product_key 
       FROM applications a 
       LEFT JOIN products p ON p.id = a.product_id 
       WHERE a.id = @0`,
      [applicationId]
    );
    
    if (!appWithProduct.length) {
      // Try agent_applications table (use client_id mapped as user_id for consistency)
      appWithProduct = await AppDataSource.query(
        `SELECT TOP 1 a.client_id as user_id, p.key_slug as product_key 
         FROM agent_applications a 
         LEFT JOIN products p ON p.id = a.product_id 
         WHERE a.id = @0`,
        [applicationId]
      );
      if (!appWithProduct.length) {
        return res.status(404).json({ error: 'application_not_found' });
      }
    }
    
    // Check if test form - exempt from profile requirements
    const productKey = appWithProduct[0].product_key || '';
    if (productKey.startsWith('test_')) {
      console.log(`[requireProfileComplete] Skipping profile check for test form: ${productKey}`);
      return next();
    }

    const userId = String(appWithProduct[0].user_id);

    // Get user info
    const [user] = await AppDataSource.query('SELECT TOP 1 cell_phone, kyc_status FROM users WHERE id=@0', [userId]);
    
    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    const missing: string[] = [];
    
    // Require cell phone
    if (!user.cell_phone) missing.push('cellphone_number');

    // Require KYC verification
    if (user.kyc_status !== 'PASSED') {
      missing.push('kyc_verification');
    }

    // Check comprehensive profile completeness using new service
    const profileCheck = await checkProfileCompleteness(userId);
    
    if (!profileCheck.isComplete) {
      // Add missing fields to the response
      if (profileCheck.missingFields.identity && profileCheck.missingFields.identity.length > 0) {
        missing.push(...profileCheck.missingFields.identity.map(f => `identity.${f}`));
      }
      if (profileCheck.missingFields.contact && profileCheck.missingFields.contact.length > 0) {
        missing.push(...profileCheck.missingFields.contact.map(f => `contact.${f}`));
      }
      if (profileCheck.missingFields.address && profileCheck.missingFields.address.length > 0) {
        missing.push(...profileCheck.missingFields.address.map(f => `address.${f}`));
      }
      if (profileCheck.missingFields.employment && profileCheck.missingFields.employment.length > 0) {
        missing.push(...profileCheck.missingFields.employment.map(f => `employment.${f}`));
      }
    }

    if (missing.length) {
      return res.status(422).json({ 
        error: 'profile_incomplete', 
        missing,
        completionPercentage: profileCheck.completionPercentage,
        requiredSteps: profileCheck.requiredSteps,
        message: 'Please complete your profile before submitting applications',
        redirectTo: '/complete-profile'
      });
    }
    
    return next();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[requireProfileComplete] Error:', err);
    return res.status(500).json({ error: 'profile_policy_failed' });
  }
}