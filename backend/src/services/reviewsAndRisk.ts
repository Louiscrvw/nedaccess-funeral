import { QueryRunner } from 'typeorm';
import { kycReviews as QKycReviews } from '../queries';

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
  IDENTITY_MISMATCH = 'IDENTITY_MISMATCH',
  DUPLICATE_IDENTITY = 'DUPLICATE_IDENTITY',
  FAKE_DOCUMENT_SUSPECTED = 'FAKE_DOCUMENT_SUSPECTED',
  EXPIRED_DOCUMENT = 'EXPIRED_DOCUMENT',
  MULTIPLE_FAILED_ATTEMPTS = 'MULTIPLE_FAILED_ATTEMPTS',
  RAPID_RESUBMISSION = 'RAPID_RESUBMISSION',
  SUSPICIOUS_PATTERN = 'SUSPICIOUS_PATTERN',
  VELOCITY_BREACH = 'VELOCITY_BREACH',
  VPN_DETECTED = 'VPN_DETECTED',
  DEVICE_FINGERPRINT_CHANGE = 'DEVICE_FINGERPRINT_CHANGE',
  LOCATION_MISMATCH = 'LOCATION_MISMATCH',
  BOT_SUSPECTED = 'BOT_SUSPECTED',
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

  const existing = await QKycReviews.checkKycReviewExists(kycSessionId, queryRunner);

  if (existing && existing.length > 0) {
    await QKycReviews.updateKycReview(kycSessionId, reviewType, riskLevel || null, notes || null, queryRunner);
    return Number(existing[0].id);
  } else {
    const result = await QKycReviews.insertKycReview(kycSessionId, ReviewStatus.PENDING, reviewType, riskLevel || null, notes || null, queryRunner);
    return Number(result[0].id);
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
  await QKycReviews.updateKycReviewDecision(kycSessionId, status, reviewerId, reason || null, notes || null, queryRunner);
}

/**
 * Create a risk event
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
  const result = await QKycReviews.insertRiskEvent(
    {
      kycSessionId,
      eventType,
      riskLevel,
      riskScore: riskScore || 0,
      description,
      source,
      metadata: metadata ? JSON.stringify(metadata) : null,
    },
    queryRunner
  );
  return Number(result[0].id);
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
  await QKycReviews.resolveRiskEvent(riskEventId, resolvedBy, queryRunner);
}

/**
 * Check if user has recent failed KYC attempts (risk indicator)
 */
export async function checkRecentFailedAttempts(userId: string, windowHours: number = 24): Promise<{
  count: number;
  shouldFlag: boolean;
}> {
  const result = await QKycReviews.countRecentFailedAttempts(userId, windowHours);
  const count = Number(result[0]?.count || 0);
  return {
    count,
    shouldFlag: count >= 3,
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
  const result = await QKycReviews.checkDuplicateIdentity(idNumber, excludeUserId);
  const userIds = result.map((r: any) => r.user_id);
  
  return {
    duplicateCount: userIds.length,
    shouldFlag: userIds.length > 0,
    userIds,
  };
}

/**
 * Get pending reviews for admin dashboard
 */
export async function getPendingReviews(limit: number = 50): Promise<any[]> {
  return QKycReviews.getPendingReviews(limit);
}

/**
 * Get unresolved high-risk events
 */
export async function getUnresolvedHighRiskEvents(limit: number = 50): Promise<any[]> {
  return QKycReviews.getUnresolvedHighRiskEvents(limit);
}
