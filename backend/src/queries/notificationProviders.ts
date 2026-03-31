import { runQuery, SqlParams } from './base';

// ─── SendGrid / generic provider queries ─────────────────────────────────────

export async function countNotificationProviders(): Promise<{ count: number }[]> {
  return runQuery<{ count: number }[]>('SELECT COUNT(*) as count FROM notification_providers');
}

export async function deactivateAllByProvider(provider: string): Promise<void> {
  return runQuery<void>(
    'UPDATE notification_providers SET is_active=0 WHERE provider=@0',
    [provider]
  );
}

export async function checkProviderExists(name: string): Promise<any[]> {
  return runQuery<any[]>(
    'SELECT TOP 1 name FROM notification_providers WHERE name=@0',
    [name]
  );
}

export async function updateProvider(params: {
  name: string;
  apiKey: string;
  fromEmail: string | null;
  fromName: string | null;
  baseUrl: string | null;
  isActive: number;
}): Promise<void> {
  const sql = `
    UPDATE notification_providers
    SET api_key=@1, from_email=@2, from_name=@3, base_url=@4, is_active=@5, updated_at=GETUTCDATE()
    WHERE name=@0
  `;
  const params_: SqlParams = [
    params.name,
    params.apiKey,
    params.fromEmail,
    params.fromName,
    params.baseUrl,
    params.isActive,
  ];
  return runQuery<void>(sql, params_);
}

export async function insertProvider(params: {
  name: string;
  apiKey: string;
  fromEmail: string | null;
  fromName: string | null;
  baseUrl: string | null;
  provider: string;
  isActive: number;
}): Promise<void> {
  const sql = `
    INSERT INTO notification_providers (name, api_key, from_email, from_name, base_url, provider, is_active)
    VALUES (@0, @1, @2, @3, @4, @5, @6)
  `;
  const params_: SqlParams = [
    params.name,
    params.apiKey,
    params.fromEmail,
    params.fromName,
    params.baseUrl,
    params.provider,
    params.isActive,
  ];
  return runQuery<void>(sql, params_);
}

export async function getProviderByName(name: string): Promise<any[]> {
  return runQuery<any[]>(
    'SELECT TOP 1 api_key, from_email, from_name, base_url, provider FROM notification_providers WHERE name=@0',
    [name]
  );
}

export async function updateProviderValidatedAt(name: string): Promise<void> {
  return runQuery<void>(
    'UPDATE notification_providers SET validated_at=GETUTCDATE() WHERE name=@0',
    [name]
  );
}

export async function listProviders(): Promise<any[]> {
  return runQuery<any[]>(`
    SELECT name, from_email, from_name, base_url, provider, is_active, validated_at, created_at, updated_at
    FROM notification_providers
    ORDER BY provider ASC, is_active DESC, name ASC
  `);
}

export async function listProvidersByType(provider: string): Promise<any[]> {
  return runQuery<any[]>(
    `SELECT name, from_email, from_name, base_url, provider, is_active, validated_at, created_at, updated_at
     FROM notification_providers
     WHERE provider=@0
     ORDER BY is_active DESC, name ASC`,
    [provider]
  );
}

export async function getProviderForActivation(name: string): Promise<any[]> {
  return runQuery<any[]>(
    'SELECT TOP 1 name, provider FROM notification_providers WHERE name=@0',
    [name]
  );
}

export async function getProviderForDeletion(name: string): Promise<any[]> {
  return runQuery<any[]>(
    'SELECT TOP 1 name, is_active FROM notification_providers WHERE name=@0',
    [name]
  );
}

export async function activateProvider(name: string): Promise<void> {
  return runQuery<void>(
    'UPDATE notification_providers SET is_active=1, updated_at=GETUTCDATE() WHERE name=@0',
    [name]
  );
}

export async function deleteProvider(name: string): Promise<void> {
  return runQuery<void>('DELETE FROM notification_providers WHERE name=@0', [name]);
}

// ─── Notifications-API specific ──────────────────────────────────────────────

export async function getActiveNotificationsApiProvider(): Promise<{ api_key: string; base_url: string }[]> {
  return runQuery<{ api_key: string; base_url: string }[]>(`
    SELECT TOP 1 api_key, base_url
    FROM notification_providers
    WHERE provider='notifications-api' AND is_active=1 AND base_url IS NOT NULL
  `);
}

// ─── SendGrid specific ───────────────────────────────────────────────────────

export async function getActiveSendGridProvider(): Promise<{ api_key: string; from_email: string; from_name: string }[]> {
  return runQuery<{ api_key: string; from_email: string; from_name: string }[]>(`
    SELECT TOP 1 api_key, from_email, from_name
    FROM notification_providers
    WHERE provider='sendgrid' AND is_active=1
  `);
}

// ─── Legacy aliases (used by admin.emailCreds.ts) ────────────────────────────

export async function countEmailCredentials(): Promise<{ count: number }[]> {
  return runQuery<{ count: number }[]>(
    "SELECT COUNT(*) as count FROM notification_providers WHERE provider='sendgrid'"
  );
}

export async function deactivateAllEmailCredentials(): Promise<void> {
  return deactivateAllByProvider('sendgrid');
}

export async function checkEmailCredentialExists(name: string): Promise<any[]> {
  return runQuery<any[]>(
    "SELECT TOP 1 name FROM notification_providers WHERE name=@0 AND provider='sendgrid'",
    [name]
  );
}

export async function updateEmailCredential(params: {
  name: string;
  apiKey: string;
  fromEmail: string;
  fromName: string;
  isActive: number;
}): Promise<void> {
  return updateProvider({
    name: params.name,
    apiKey: params.apiKey,
    fromEmail: params.fromEmail,
    fromName: params.fromName,
    baseUrl: null,
    isActive: params.isActive,
  });
}

export async function insertEmailCredential(params: {
  name: string;
  apiKey: string;
  fromEmail: string;
  fromName: string;
  provider: string;
  isActive: number;
}): Promise<void> {
  return insertProvider({
    name: params.name,
    apiKey: params.apiKey,
    fromEmail: params.fromEmail,
    fromName: params.fromName,
    baseUrl: null,
    provider: params.provider,
    isActive: params.isActive,
  });
}

export async function getEmailCredentialByName(name: string): Promise<any[]> {
  return runQuery<any[]>(
    "SELECT TOP 1 api_key, from_email, from_name FROM notification_providers WHERE name=@0 AND provider='sendgrid'",
    [name]
  );
}

export async function updateEmailCredentialValidatedAt(name: string): Promise<void> {
  return updateProviderValidatedAt(name);
}

export async function listEmailCredentials(): Promise<any[]> {
  return runQuery<any[]>(`
    SELECT name, from_email, from_name, provider, is_active, validated_at, created_at, updated_at
    FROM notification_providers
    WHERE provider='sendgrid'
    ORDER BY is_active DESC, name ASC
  `);
}

export async function getEmailCredentialForActivation(name: string): Promise<any[]> {
  return runQuery<any[]>(
    "SELECT TOP 1 name FROM notification_providers WHERE name=@0 AND provider='sendgrid'",
    [name]
  );
}

export async function getEmailCredentialForDeletion(name: string): Promise<any[]> {
  return runQuery<any[]>(
    "SELECT TOP 1 name, is_active FROM notification_providers WHERE name=@0 AND provider='sendgrid'",
    [name]
  );
}

export async function activateEmailCredential(name: string): Promise<void> {
  return activateProvider(name);
}

export async function deleteEmailCredential(name: string): Promise<void> {
  return deleteProvider(name);
}
