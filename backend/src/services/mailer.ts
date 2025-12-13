import sgMail from '@sendgrid/mail';
import { config } from '../config/config';
import { AppDataSource } from '../config/typeorm.ops';
import { openSecret } from './secrets';

export type MailMessage = {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  from?: string;
};

// Initialize providers lazily to avoid side-effects in tests
let sendgridInitialized = false;

// Cache for database credentials
let cachedCredential: { apiKey: string; fromEmail: string; fromName: string } | null = null;
let cacheExpiry: number = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

async function loadActiveCredential(): Promise<{ apiKey: string; fromEmail: string; fromName: string }> {
  if (cachedCredential && Date.now() < cacheExpiry) {
    return cachedCredential;
  }

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  // Query database for active credential
  const rows = await AppDataSource.query(
    'SELECT TOP 1 api_key, from_email, from_name FROM email_credentials WHERE is_active=1 AND provider=@0',
    ['sendgrid']
  );

  if (!rows.length) {
    throw new Error('No active email credentials configured in database');
  }

  const decryptedKey = openSecret(String(rows[0].api_key));
  cachedCredential = {
    apiKey: decryptedKey,
    fromEmail: String(rows[0].from_email),
    fromName: String(rows[0].from_name),
  };
  cacheExpiry = Date.now() + CACHE_TTL_MS;

  return cachedCredential;
}

export function clearCredentialCache(): void {
  cachedCredential = null;
  cacheExpiry = 0;
  sendgridInitialized = false;
}

async function ensureSendgrid(): Promise<void> {
  if (sendgridInitialized && cachedCredential) return;
  
  const cred = await loadActiveCredential();
  sgMail.setApiKey(cred.apiKey);
  sendgridInitialized = true;
}

export async function sendMail(msg: MailMessage): Promise<void> {
  // Load credentials from database
  await ensureSendgrid();
  const cred = await loadActiveCredential();
  
  const fromAddress = msg.from || cred.fromEmail;
  const fromName = cred.fromName;
  
  await sgMail.send({
    to: msg.to,
    from: {
      email: fromAddress,
      name: fromName,
    },
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  } as any);
}


