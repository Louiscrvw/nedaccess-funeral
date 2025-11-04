import { env } from '../config/env';
import fetch from 'node-fetch';

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string };
type UserInfo = { sub: string; email?: string; email_verified?: boolean };

export async function keycloakToken(username: string, password: string): Promise<TokenResponse> {
  if (!env.KEYCLOAK_BASE_URL || !env.KEYCLOAK_REALM || !env.KEYCLOAK_FRONTEND_CLIENT_ID) {
    throw new Error('Keycloak not configured');
  }
  const url = `${env.KEYCLOAK_BASE_URL}/realms/${env.KEYCLOAK_REALM}/protocol/openid-connect/token`;
  const body = new URLSearchParams();
  body.set('grant_type', 'password');
  body.set('client_id', env.KEYCLOAK_FRONTEND_CLIENT_ID);
  if (env.KEYCLOAK_FRONTEND_CLIENT_SECRET) body.set('client_secret', env.KEYCLOAK_FRONTEND_CLIENT_SECRET);
  body.set('scope', 'openid');
  body.set('username', username);
  body.set('password', password);

  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  if (!res.ok) {
    let detail = '';
    try {
      detail = await res.text();
    } catch {
      detail = '';
    }
    throw new Error(`keycloak_token_failed:${res.status}:${detail?.slice(0, 500)}`);
  }
  return (await res.json()) as TokenResponse;
}

export async function keycloakUserInfo(accessToken: string): Promise<UserInfo> {
  const url = `${env.KEYCLOAK_BASE_URL}/realms/${env.KEYCLOAK_REALM}/protocol/openid-connect/userinfo`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) {
    let detail = '';
    try {
      detail = await res.text();
    } catch {
      detail = '';
    }
    throw new Error(`keycloak_userinfo_failed:${res.status}:${detail?.slice(0, 500)}`);
  }
  return (await res.json()) as UserInfo;
}


