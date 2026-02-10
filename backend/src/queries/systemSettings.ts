import { runQuery, SqlParams } from './base';

/**
 * Get system setting by key
 * @param settingKey - Setting key to fetch
 * @returns Setting record or null
 */
export async function getSystemSetting(settingKey: string): Promise<any> {
  const sql = 'SELECT TOP 1 * FROM system_settings WHERE setting_key=@0';
  const rows = await runQuery<any[]>(sql, [settingKey]);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * List system settings by category
 * @param category - Category to filter by (e.g., 'feature_flags', 'kyc_settings')
 * @returns Array of setting records
 */
export async function listSystemSettingsByCategory(category: string): Promise<any[]> {
  const sql = 'SELECT * FROM system_settings WHERE category=@0 ORDER BY setting_key ASC';
  return runQuery<any[]>(sql, [category]);
}

/**
 * List all system settings
 * @param category - Optional category to filter by
 * @returns Array of setting records
 */
export async function listSystemSettings(category?: string): Promise<any[]> {
  if (category) {
    return listSystemSettingsByCategory(category);
  }
  const sql = 'SELECT * FROM system_settings ORDER BY category, setting_key ASC';
  return runQuery<any[]>(sql);
}

/**
 * Update system setting value
 * @param settingKey - Setting key
 * @param settingValue - New value
 * @param updatedBy - User who updated the setting
 * @returns Result of update operation
 */
export async function updateSystemSetting(settingKey: string, settingValue: string, updatedBy?: string): Promise<any> {
  const sql = `
    UPDATE system_settings 
    SET setting_value=@1, updated_by=@2, updated_at=GETUTCDATE() 
    WHERE setting_key=@0
  `;
  const params: SqlParams = [settingKey, settingValue, updatedBy || null];
  return runQuery<any>(sql, params);
}

/**
 * Insert system setting
 * @param params - Setting parameters
 * @returns Result of insert operation
 */
export async function insertSystemSetting(params: {
  settingKey: string;
  settingValue: string;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  category?: string;
  description?: string;
  isSensitive?: boolean;
  updatedBy?: string;
}): Promise<any> {
  const sql = `
    INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive, updated_by)
    OUTPUT INSERTED.id
    VALUES (@0, @1, @2, @3, @4, @5, @6)
  `;
  const queryParams: SqlParams = [
    params.settingKey,
    params.settingValue,
    params.valueType,
    params.category || null,
    params.description || null,
    params.isSensitive ? 1 : 0,
    params.updatedBy || null
  ];
  return runQuery<any>(sql, queryParams);
}

/**
 * Delete system setting by key
 * @param settingKey - Setting key to delete
 * @returns Result of delete operation
 */
export async function deleteSystemSetting(settingKey: string): Promise<any> {
  const sql = 'DELETE FROM system_settings WHERE setting_key=@0';
  const params: SqlParams = [settingKey];
  return runQuery<any>(sql, params);
}
