import { runQuery, SqlParams, withTransaction } from './base';

/**
 * Get user's notifications with delivery status
 * @param userId - User ID
 * @param limit - Maximum number of notifications to return (default: 200)
 * @returns Notifications with delivery details
 */
export async function getUserNotifications(userId: string, limit: number = 200): Promise<any[]> {
  const sql = `
    SELECT d.id, n.title, n.body, d.status, d.sent_at, d.read_at, n.created_at
    FROM notification_deliveries d
    JOIN notifications n ON n.id = d.notification_id
    WHERE d.user_id=@0
    ORDER BY COALESCE(d.read_at, d.sent_at, n.created_at) DESC
    OFFSET 0 ROWS FETCH NEXT @1 ROWS ONLY
  `;
  const params: SqlParams = [userId, limit];
  return runQuery<any[]>(sql, params);
}

/**
 * Mark notification as read
 * @param deliveryId - Notification delivery ID
 * @param userId - User ID (for ownership verification)
 * @returns Result of update operation
 */
export async function markNotificationAsRead(deliveryId: number, userId: string): Promise<any> {
  const sql = `
    UPDATE notification_deliveries 
    SET status='READ', read_at=GETUTCDATE() 
    WHERE id=@0 AND user_id=@1
  `;
  const params: SqlParams = [deliveryId, userId];
  return runQuery<any>(sql, params);
}

/**
 * Create a notification
 */
export async function createNotification(params: {
	title: string;
	body: string;
	audience: string | null; // JSON stringified
	scheduledAt: Date | null;
	status: string;
	createdBy: string;
}): Promise<{ id: number }[]> {
	const sql = `
		INSERT INTO notifications (title, body, audience, scheduled_at, status, created_by)
		OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4, @5)
	`;
	const queryParams: SqlParams = [
		params.title,
		params.body,
		params.audience,
		params.scheduledAt,
		params.status,
		params.createdBy
	];
	return runQuery<{ id: number }[]>(sql, queryParams);
}

/**
 * Bulk insert notification deliveries
 * Uses multiple VALUES clauses for MS SQL Server
 */
export async function bulkInsertNotificationDeliveries(params: {
	notificationId: number;
	userIds: (string | number)[];
}): Promise<void> {
	if (params.userIds.length === 0) {
		return;
	}
	
	// Build SQL with multiple VALUES clauses for MS SQL Server
	// MS SQL Server supports: VALUES (@0, @1), (@2, @3), ...
	const valueClauses: string[] = [];
	const queryParams: SqlParams = [];
	
	params.userIds.forEach((userId) => {
		const paramIndex = queryParams.length;
		valueClauses.push(`(@${paramIndex}, @${paramIndex + 1}, 'PENDING')`);
		queryParams.push(params.notificationId, String(userId));
	});
	
	const sql = `INSERT INTO notification_deliveries (notification_id, user_id, status) VALUES ${valueClauses.join(', ')}`;
	
	return runQuery<void>(sql, queryParams);
}

/**
 * List all notifications (admin)
 */
export async function listNotifications(limit: number = 500): Promise<any[]> {
	const sql = `SELECT TOP ${limit} * FROM notifications ORDER BY created_at DESC`;
	return runQuery<any[]>(sql);
}

/**
 * List notification deliveries for a notification
 */
export async function listNotificationDeliveries(notificationId: number): Promise<any[]> {
	const sql = 'SELECT * FROM notification_deliveries WHERE notification_id=@0 ORDER BY id ASC';
	return runQuery<any[]>(sql, [notificationId]);
}
