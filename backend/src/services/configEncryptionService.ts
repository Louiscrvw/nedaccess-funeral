import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;

let KEY: Buffer | null = null;

function getKey(): Buffer {
  if (KEY) return KEY;
  const hex = process.env.CONFIG_ENCRYPTION_KEY;
  if (!hex || hex.length !== 64) {
    throw new Error(
      'CONFIG_ENCRYPTION_KEY must be set as a 64-char hex string (32 bytes). ' +
      'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }
  KEY = Buffer.from(hex, 'hex');
  if (KEY.length !== 32) {
    throw new Error('CONFIG_ENCRYPTION_KEY decoded to wrong length — expected 32 bytes');
  }
  return KEY;
}

/**
 * Encrypt a plaintext string with AES-256-GCM.
 * Returns format: iv(hex):authTag(hex):ciphertext(hex)
 */
export function encryptConfig(plaintext: string): string {
  const key = getKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt an AES-256-GCM ciphertext string produced by encryptConfig().
 */
export function decryptConfig(ciphertext: string): string {
  const key = getKey();
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted config format — expected iv:tag:data');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex as string, 'hex');
  const tag = Buffer.from(tagHex as string, 'hex');
  const data = Buffer.from(dataHex as string, 'hex');

  if (tag.length !== TAG_LENGTH) {
    throw new Error(`Invalid auth tag length: ${tag.length} (expected ${TAG_LENGTH})`);
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return decipher.update(data).toString('utf8') + decipher.final('utf8');
}

/**
 * Check whether CONFIG_ENCRYPTION_KEY is available.
 * Returns false if not set — callers can decide to skip encryption.
 */
export function isConfigEncryptionAvailable(): boolean {
  const hex = process.env.CONFIG_ENCRYPTION_KEY;
  return !!hex && hex.length === 64;
}
