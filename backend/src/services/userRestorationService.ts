import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import { audit } from './audit';
import crypto from 'crypto';
import { sendAccountRestoration } from './email';
import { env } from '../config/env';

export async function restoreDeletedUser(params: {
  deletedUserId: number;
  restoredByUserId: number;
  restoredByIp: string;
}): Promise<{ newUserId: number; email: string }> {
  const connection = AppDataSource;
  
  if (!connection.isInitialized) {
    await connection.initialize();
  }
  
  const queryRunner = connection.createQueryRunner();
  await queryRunner.connect();
  await queryRunner.startTransaction();
  
  try {
    // 1. Get deletion history
    const history = await queryRunner.query(
      `SELECT * FROM user_deletion_history 
       WHERE deleted_user_id = @0 
       AND restored_at IS NULL 
       AND hard_deleted_at IS NULL
       ORDER BY deleted_at DESC`,
      [params.deletedUserId]
    );
    
    if (!history.length) {
      throw new Error('No restoration data found for this user');
    }
    
    const deletionRecord = history[0];
    const originalEmail = deletionRecord.original_email;
    
    // 2. Check if email is already in use
    const existingUser = await queryRunner.query(
      'SELECT id FROM users WHERE email = @0',
      [originalEmail]
    );
    
    if (existingUser.length > 0) {
      throw new Error(`Email ${originalEmail} is already in use by another account`);
    }
    
    // 3. Create NEW user account
    const newUserResult = await queryRunner.query(
      `DECLARE @OutputTable TABLE (id BIGINT);
       INSERT INTO users (email, roles, email_verified_at, cell_phone, created_at)
       OUTPUT INSERTED.id INTO @OutputTable
       VALUES (@0, @1, NULL, @2, GETUTCDATE());
       SELECT * FROM @OutputTable`,
      [originalEmail, JSON.stringify(['user']), deletionRecord.original_cell_phone]
    );
    
    const newUserId = newUserResult[0].id;
    
    // 4. Generate restoration token (for password setup)
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    
    await queryRunner.query(
      `INSERT INTO user_restoration_tokens (user_id, token, expires_at)
       VALUES (@0, @1, @2)`,
      [newUserId, token, expiresAt]
    );
    
    // 5. Update deletion history
    await queryRunner.query(
      `UPDATE user_deletion_history 
       SET restored_at = GETUTCDATE(),
           restored_by_user_id = @1,
           new_user_id = @2
       WHERE id = @0`,
      [deletionRecord.id, params.restoredByUserId, newUserId]
    );
    
    // 6. Audit log
    await audit({
      actorId: String(params.restoredByUserId),
      action: 'user.restore',
      resourceType: 'user',
      resourceId: String(newUserId),
      ip: params.restoredByIp,
      meta: {
        originalUserId: params.deletedUserId,
        newUserId,
        originalEmail,
      },
    });
    
    await queryRunner.commitTransaction();
    
    // 7. Send restoration email (outside transaction)
    try {
      const baseUrl = env.FRONTEND_ORIGIN || 'https://nedaccess.today-ww.net';
      const setupUrl = `${baseUrl}/restore-account?token=${token}`;
      
      await sendAccountRestoration({
        email: originalEmail,
        setupUrl,
      });
    } catch (emailErr) {
      logger.error('Failed to send restoration email', { email: originalEmail, error: emailErr });
      // Don't fail the restoration if email fails
    }
    
    return { newUserId, email: originalEmail };
  } catch (error) {
    await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    await queryRunner.release();
  }
}

export async function canRestoreUser(deletedUserId: number): Promise<{
  canRestore: boolean;
  reason?: string;
  email?: string;
  deletedAt?: Date;
}> {
  const history = await AppDataSource.query(
    `SELECT * FROM user_deletion_history 
     WHERE deleted_user_id = @0 
     AND restored_at IS NULL 
     AND hard_deleted_at IS NULL
     ORDER BY deleted_at DESC`,
    [deletedUserId]
  );
  
  if (!history.length) {
    return {
      canRestore: false,
      reason: 'No deletion record found or user already restored',
    };
  }
  
  const record = history[0];
  
  // Check if email is available
  const existingUser = await AppDataSource.query(
    'SELECT id FROM users WHERE email = @0',
    [record.original_email]
  );
  
  if (existingUser.length > 0) {
    return {
      canRestore: false,
      reason: `Email ${record.original_email} is already in use`,
      email: record.original_email,
      deletedAt: record.deleted_at,
    };
  }
  
  return {
    canRestore: true,
    email: record.original_email,
    deletedAt: record.deleted_at,
  };
}
