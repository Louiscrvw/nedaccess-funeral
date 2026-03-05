import { runQuery } from './base';

export async function createHandoffToken(params: {
  userId: number | string;
  kycSessionId: number | string;
  token: string;
  pin: string;
  expiresAt: Date;
}) {
  return runQuery<any>(
    `INSERT INTO mobile_handoff_tokens (user_id, kyc_session_id, token, pin, pin_attempts, status, expires_at)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, 0, 'PENDING', @4)`,
    [params.userId, params.kycSessionId, params.token, params.pin, params.expiresAt]
  );
}

export async function getHandoffToken(token: string) {
  return runQuery<any>(
    `SELECT TOP 1 id, token, pin, pin_attempts, user_id, kyc_session_id, status, expires_at, authenticated_at, completed_at
     FROM mobile_handoff_tokens WHERE token = @0`,
    [token]
  );
}

export async function incrementPinAttempts(token: string) {
  return runQuery<any>(
    `UPDATE mobile_handoff_tokens
     SET pin_attempts = pin_attempts + 1
     OUTPUT INSERTED.pin_attempts
     WHERE token = @0`,
    [token]
  );
}

export async function markHandoffAuthenticated(token: string) {
  return runQuery<any>(
    `UPDATE mobile_handoff_tokens
     SET status = 'AUTHENTICATED', authenticated_at = GETUTCDATE(), pin_attempts = 0
     WHERE token = @0 AND status = 'PENDING'`,
    [token]
  );
}

export async function markHandoffExpired(token: string) {
  return runQuery<any>(
    `UPDATE mobile_handoff_tokens SET status = 'EXPIRED' WHERE token = @0`,
    [token]
  );
}

export async function markHandoffCompleted(token: string) {
  return runQuery<any>(
    `UPDATE mobile_handoff_tokens
     SET status = 'COMPLETED', completed_at = GETUTCDATE()
     WHERE token = @0 AND status = 'AUTHENTICATED'`,
    [token]
  );
}

export async function getActiveHandoffForUser(userId: number | string) {
  return runQuery<any>(
    `SELECT TOP 1 id, token, status, expires_at
     FROM mobile_handoff_tokens
     WHERE user_id = @0 AND status IN ('PENDING', 'AUTHENTICATED') AND expires_at > GETUTCDATE()
     ORDER BY created_at DESC`,
    [userId]
  );
}
