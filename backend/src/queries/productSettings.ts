import { runQuery } from './base';

export async function getProductSetting(productId: number, settingKey: string): Promise<any[]> {
  return runQuery<any>(
    'SELECT * FROM product_settings WHERE product_id = @0 AND setting_key = @1',
    [productId, settingKey]
  );
}

export async function upsertProductSetting(
  productId: number,
  settingKey: string,
  settingValue: string
): Promise<void> {
  return runQuery<void>(
    `MERGE product_settings AS target
     USING (SELECT @0 AS product_id, @1 AS setting_key, @2 AS setting_value) AS source
     ON target.product_id = source.product_id AND target.setting_key = source.setting_key
     WHEN MATCHED THEN
       UPDATE SET setting_value = source.setting_value, updated_at = GETUTCDATE()
     WHEN NOT MATCHED THEN
       INSERT (product_id, setting_key, setting_value)
       VALUES (source.product_id, source.setting_key, source.setting_value);`,
    [productId, settingKey, settingValue]
  );
}

export async function deleteProductSetting(productId: number, settingKey: string): Promise<void> {
  return runQuery<void>(
    'DELETE FROM product_settings WHERE product_id = @0 AND setting_key = @1',
    [productId, settingKey]
  );
}

export async function getAllProductSettings(productId: number): Promise<any[]> {
  return runQuery<any>(
    'SELECT * FROM product_settings WHERE product_id = @0',
    [productId]
  );
}

export async function getSettingForAllProducts(settingKey: string): Promise<any[]> {
  return runQuery<any>(
    'SELECT ps.product_id, ps.setting_key, ps.setting_value FROM product_settings ps WHERE ps.setting_key = @0',
    [settingKey]
  );
}

export async function getMultipleSettingsForAllProducts(settingKeys: string[]): Promise<any[]> {
  if (settingKeys.length === 0) return [];
  const placeholders = settingKeys.map((_, i) => `@${i}`).join(',');
  return runQuery<any>(
    `SELECT ps.product_id, ps.setting_key, ps.setting_value FROM product_settings ps WHERE ps.setting_key IN (${placeholders})`,
    settingKeys
  );
}
