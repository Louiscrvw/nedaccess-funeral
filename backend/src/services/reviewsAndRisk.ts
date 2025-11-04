import { AppDataSource } from '../config/typeorm.ops';
import { QueryRunner } from 'typeorm';

/**
 * Review Types - Why a KYC session was flagged for manual review
 */
export enum ReviewType {
  LOW_FACE_MATCH_CONFIDENCE = 'LOW_FACE_MATCH_CONFIDENCE',
  LOW_OCR_CONFIDENCE = 'LOW_OCR_CONFIDENCE',
  IDENTITY_MISMATCH = 'IDENTITY_MISMATCH',
  DOCUMENT_QUALITY_ISSUES = 'DOCUMENT_QUALITY_ISSUES',
  SUSPECTED_FAKE_DOCUMENT = 'SUSPECTED_FAKE_DOCUMENT',
  EXPIRED_DOCUMENT = 'EXPIRED_DOCUMENT',
  MANUAL_ESCALATION = 'MANUAL_ESCALATION',
  AGENT_REQUESTED_REVIEW = 'AGENT_REQUESTED_REVIEW',
  USER_DISPUTE = 'USER_DISPUTE',
}

/**
 * Risk Event Types
 */
export enum RiskEventType {
  // Identity Risks
  IDENTITY_MISMATCH = 'IDENTITY_MISMATCH',
  DUPLICATE_IDENTITY = 'DUPLICATE_IDENTITY',
  FAKE_DOCUMENT_SUSPECTED = 'FAKE_DOCUMENT_SUSPECTED',
  EXPIRED_DOCUMENT = 'EXPIRED_DOCUMENT',
  
  // Behavioral Risks
  MULTIPLE_FAILED_ATTEMPTS = 'MULTIPLE_FAILED_ATTEMPTS',
  RAPID_RESUBMISSION = 'RAPID_RESUBMISSION',
  SUSPICIOUS_PATTERN = 'SUSPICIOUS_PATTERN',
  VELOCITY_BREACH = 'VELOCITY_BREACH',
  
  // Technical Risks
  VPN_DETECTED = 'VPN_DETECTED',
  DEVICE_FINGERPRINT_CHANGE = 'DEVICE_FINGERPRINT_CHANGE',
  LOCATION_MISMATCH = 'LOCATION_MISMATCH',
  BOT_SUSPECTED = 'BOT_SUSPECTED',
  
  // Compliance Risks
  WATCHLIST_MATCH = 'WATCHLIST_MATCH',
  PEP_IDENTIFIED = 'PEP_IDENTIFIED',
  HIGH_RISK_COUNTRY = 'HIGH_RISK_COUNTRY',
  AGE_RESTRICTION = 'AGE_RESTRICTION',
}

/**
 * Risk Levels
 */
export enum RiskLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

/**
 * Review Status
 */
export enum ReviewStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  ESCALATED = 'ESCALATED',
}

/**
 * Create a KYC review record (flag session for manual review)
 */
export async function createKycReview(params: {
  kycSessionId: number;
  reviewType: ReviewType | string;
  riskLevel?: RiskLevel | string;
  notes?: string;
  queryRunner?: QueryRunner;
}): Promise<number> {
  const { kycSessionId, reviewType, riskLevel, notes, queryRunner } = params;
  
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;
  
  try {
    if (!queryRunner) {
      await qr.connect();
    }

    // Check if review already exists
    const existing = await qr.query(
      'SELECT TOP 1 id FROM kyc_reviews WHERE kyc_session_id=@0',
      [kycSessionId]
    );

    if (existing && existing.length > 0) {
      // Update existing review
      await qr.query(
        `UPDATE kyc_reviews 
         SET review_type=@1, risk_level=@2, review_notes=@3, updated_at=GETUTCDATE() 
         WHERE kyc_session_id=@0`,
        [kycSessionId, reviewType, riskLevel || null, notes || null]
      );
      return Number(existing[0].id);
    } else {
      // Create new review
      const result = await qr.query(
        `INSERT INTO kyc_reviews 
         (kyc_session_id, review_status, review_type, risk_level, review_notes) 
         OUTPUT INSERTED.id
         VALUES (@0, @1, @2, @3, @4)`,
        [kycSessionId, ReviewStatus.PENDING, reviewType, riskLevel || null, notes || null]
      );
      return Number(result[0].id);
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Update review status (approve/reject)
 */
export async function updateReviewDecision(params: {
  kycSessionId: number;
  status: 'APPROVED' | 'REJECTED';
  reviewerId: string;
  reason?: string;
  notes?: string;
  queryRunner?: QueryRunner;
}): Promise<void> {
  const { kycSessionId, status, reviewerId, reason, notes, queryRunner } = params;
  
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;
  
  try {
    if (!queryRunner) {
      await qr.connect();
    }

    await qr.query(
      `UPDATE kyc_reviews 
       SET review_status=@1, reviewer_id=@2, decision_reason=@3, review_notes=@4, 
           reviewed_at=GETUTCDATE(), updated_at=GETUTCDATE() 
       WHERE kyc_session_id=@0`,
      [kycSessionId, status, reviewerId, reason || null, notes || null]
    );
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Create a risk event
 * Note: user_id is derived from kyc_sessions.user_id, so only kyc_session_id is needed
 */
export async function createRiskEvent(params: {
  kycSessionId: number;
  eventType: RiskEventType | string;
  riskLevel: RiskLevel | string;
  riskScore?: number;
  description: string;
  source: string;
  metadata?: Record<string, any>;
  queryRunner?: QueryRunner;
}): Promise<number> {
  const { kycSessionId, eventType, riskLevel, riskScore, description, source, metadata, queryRunner } = params;
  
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;
  
  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const result = await qr.query(
      `INSERT INTO risk_events 
       (kyc_session_id, event_type, risk_level, risk_score, description, source, metadata) 
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, @4, @5, @6)`,
      [
        kycSessionId,
        eventType,
        riskLevel,
        riskScore || null,
        description,
        source,
        metadata ? JSON.stringify(metadata) : null
      ]
    );
    
    return Number(result[0].id);
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Resolve a risk event
 */
export async function resolveRiskEvent(params: {
  riskEventId: number;
  resolvedBy: string;
  queryRunner?: QueryRunner;
}): Promise<void> {
  const { riskEventId, resolvedBy, queryRunner } = params;
  
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;
  
  try {
    if (!queryRunner) {
      await qr.connect();
    }

    await qr.query(
      `UPDATE risk_events 
       SET resolved=1, resolved_at=GETUTCDATE(), resolved_by=@1 
       WHERE id=@0`,
      [riskEventId, resolvedBy]
    );
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Check if user has recent failed KYC attempts (risk indicator)
 */
export async function checkRecentFailedAttempts(userId: string, windowHours: number = 24): Promise<{
  count: number;
  shouldFlag: boolean;
}> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    `SELECT COUNT(*) as count 
     FROM kyc_sessions 
     WHERE user_id=@0 
       AND status='FAILED' 
       AND created_at >= DATEADD(HOUR, -@1, GETUTCDATE())`,
    [userId, windowHours]
  );
  
  const count = Number(result[0]?.count || 0);
  return {
    count,
    shouldFlag: count >= 3, // Flag if 3+ failed attempts in window
  };
}

/**
 * Check for duplicate identity usage (risk indicator)
 */
export async function checkDuplicateIdentity(idNumber: string, excludeUserId?: string): Promise<{
  duplicateCount: number;
  shouldFlag: boolean;
  userIds: string[];
}> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  let query = `
    SELECT DISTINCT i.kyc_session_id, ks.user_id 
    FROM identities i
    INNER JOIN kyc_sessions ks ON ks.id = i.kyc_session_id
    WHERE i.id_number=@0
  `;
  
  const params: any[] = [idNumber];
  
  if (excludeUserId) {
    query += ' AND ks.user_id != @1';
    params.push(excludeUserId);
  }
  
  const result = await AppDataSource.query(query, params);
  const userIds = result.map((r: any) => r.user_id);
  
  return {
    duplicateCount: userIds.length,
    shouldFlag: userIds.length > 0, // Flag if same ID used by different users
    userIds,
  };
}

/**
 * Get pending reviews for admin dashboard
 */
export async function getPendingReviews(limit: number = 50): Promise<any[]> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    `SELECT TOP (@1)
       kr.id,
       kr.kyc_session_id,
       kr.user_id,
       kr.review_type,
       kr.risk_level,
       kr.review_notes,
       kr.created_at,
       ks.status as session_status,
       ks.document_type
     FROM kyc_reviews kr
     LEFT JOIN kyc_sessions ks ON ks.id = kr.kyc_session_id
     WHERE kr.review_status = @0
     ORDER BY 
       CASE kr.risk_level 
         WHEN 'CRITICAL' THEN 1
         WHEN 'HIGH' THEN 2
         WHEN 'MEDIUM' THEN 3
         WHEN 'LOW' THEN 4
         ELSE 5
       END,
       kr.created_at ASC`,
    [ReviewStatus.PENDING, limit]
  );
  
  return result;
}

/**
 * Get unresolved high-risk events
 */
export async function getUnresolvedHighRiskEvents(limit: number = 50): Promise<any[]> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    `SELECT TOP (@1)
       id,
       user_id,
       kyc_session_id,
       event_type,
       risk_level,
       risk_score,
       description,
       source,
       metadata,
       created_at
     FROM risk_events
     WHERE resolved = 0
       AND risk_level IN ('HIGH', 'CRITICAL')
     ORDER BY 
       CASE risk_level 
         WHEN 'CRITICAL' THEN 1
         WHEN 'HIGH' THEN 2
         ELSE 3
       END,
       created_at ASC`,
    [limit]
  );
  
  return result;
}

