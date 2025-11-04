import crypto from 'crypto';
import path from 'path';
import { env } from '../config/env';

const IV_LEN = 12;

export function encryptPath(p: string): string {
  if (!env.FILE_PATH_ENC_KEY) return p;
  const key = crypto.createHash('sha256').update(env.FILE_PATH_ENC_KEY).digest().subarray(0, 32);
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(p, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

export function decryptPath(token: string): string {
  if (!env.FILE_PATH_ENC_KEY) return token;
  try {
    const raw = Buffer.from(token, 'base64url');
    const iv = raw.subarray(0, IV_LEN);
    const tag = raw.subarray(IV_LEN, IV_LEN + 16);
    const enc = raw.subarray(IV_LEN + 16);
    const key = crypto.createHash('sha256').update(env.FILE_PATH_ENC_KEY).digest().subarray(0, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    // Not an encrypted token; return original
    return token;
  }
}

export function secureJoin(root: string, tokenOrPath: string): string {
  const p = env.FILE_PATH_ENC_KEY ? decryptPath(tokenOrPath) : tokenOrPath;
  const joined = path.join(root, p);
  if (!joined.startsWith(path.resolve(root))) throw new Error('path_traversal');
  return joined;
}


