import crypto from 'crypto';
import { env } from '../config/env';

const IV_LEN = 12;

function getKey(): Buffer {
  if (!env.SECRETS_ENC_KEY) throw new Error('SECRETS_ENC_KEY not configured');
  return crypto.createHash('sha256').update(env.SECRETS_ENC_KEY).digest().subarray(0, 32);
}

export function sealSecret(plaintext: string): string {
  const key = getKey();
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

export function openSecret(token: string): string {
  const key = getKey();
  const raw = Buffer.from(token, 'base64url');
  const iv = raw.subarray(0, IV_LEN);
  const tag = raw.subarray(IV_LEN, IV_LEN + 16);
  const enc = raw.subarray(IV_LEN + 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
  return dec.toString('utf8');
}


