import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment from .env at module import time
dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  MAINTENANCE_MODE: z.string().default('false').transform((val) => val.toLowerCase() === 'true'),
  // OPS DB (NedAccess)
  OPS_DB_HOST: z.string().min(1),
  OPS_DB_PORT: z.coerce.number().int().positive(),
  OPS_DB_USER: z.string().min(1),
  OPS_DB_PASS: z.string().min(0),
  OPS_DB_NAME: z.string().min(1),
  // LOGS DB (NedAccess_logs)
  LOGS_DB_HOST: z.string().min(1),
  LOGS_DB_PORT: z.coerce.number().int().positive(),
  LOGS_DB_USER: z.string().min(1),
  LOGS_DB_PASS: z.string().min(0),
  LOGS_DB_NAME: z.string().min(1),
  // AWS placeholders (optional for now)
  AWS_REGION: z.string().default('us-east-1'),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  KYC_MAX_SYNC_PAGES: z.coerce.number().int().positive().default(5),
  FACE_MATCH_THRESHOLD: z.coerce.number().int().min(0).max(100).default(85),
  FACE_MATCH_ID_THRESHOLD: z.coerce.number().int().min(0).max(100).default(85),
  KYC_MAX_ATTEMPTS_PER_DAY: z.coerce.number().int().positive().default(20),
  AGE_MISMATCH_YEARS: z.coerce.number().int().positive().default(15),
  LIVENESS_MODE: z.enum(['heuristic', 'rekognition']).default('heuristic'),
  ADDRESS_MAX_AGE_DAYS: z.coerce.number().int().positive().default(90),
  BANK_MIN_COVERAGE_DAYS: z.coerce.number().int().positive().default(90),
  REKOGNITION_COLLECTION_ID: z.string().optional(),
  REKOGNITION_LIVENESS_WEB_IDENTITY_POOL_ID: z.string().optional(),
  TEXTRACT_ROLE_ARN: z.string().optional(),
  // Storage
  STORAGE_ROOT: z.string().default('storage'),
  FILE_MAX_MB: z.coerce.number().int().positive().default(10),
  FILE_PATH_ENC_KEY: z.string().optional(),
  SECRETS_ENC_KEY: z.string().optional(),
  // File Upload Security
  ENABLE_STRICT_VALIDATION: z.coerce.boolean().default(true),
  MAX_FILENAME_LENGTH: z.coerce.number().int().positive().default(255),
  ENABLE_AV_SCAN: z.coerce.boolean().default(false),
  CLAMAV_HOST: z.string().default('localhost'),
  CLAMAV_PORT: z.coerce.number().int().positive().default(3310),
  CLAMAV_TIMEOUT: z.coerce.number().int().positive().default(60000),
  // Certificates
  PUBLIC_VERIFY_URL: z.url().optional(),
  CERTIFICATE_SIGNING_SECRET: z.string().optional(),
  // Textract Queries + S3
  AWS_TEXTRACT_S3_BUCKET: z.string().optional(),
  AWS_TEXTRACT_S3_PREFIX: z.string().default('textract-processing/'),
  AWS_TEXTRACT_CLEANUP_ENABLED: z.coerce.boolean().default(true),
  AWS_TEXTRACT_MAX_RETRIES: z.coerce.number().int().min(1).max(10).default(3),
  AWS_TEXTRACT_TIMEOUT_MS: z.coerce.number().int().positive().default(30000), // timeout for StartDocumentAnalysis call only
  AWS_TEXTRACT_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  AWS_TEXTRACT_POLL_MAX_ATTEMPTS: z.coerce.number().int().positive().default(60),
  USE_TEXTRACT_QUERIES: z.coerce.boolean().default(false),
  DELETE_SOURCE_AFTER_ANALYSIS: z.coerce.boolean().default(false),
  // Liveness (Rekognition Face Liveness)
  LIVENESS_S3_BUCKET: z.string().optional(),
  LIVENESS_KMS_KEY_ID: z.string().optional(),
  LIVENESS_STS_ROLE_ARN: z.string().optional(),
  LIVENESS_CREDS_TTL_MIN: z.coerce.number().int().min(5).max(60).default(15),
  LIVENESS_PASS_THRESHOLD: z.coerce.number().int().min(0).max(100).default(80),
  LIVENESS_SESSION_DURATION_SECONDS: z.coerce.number().int().min(900).max(3600).default(900),
  LIVENESS_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(100).default(80),
  REQUIRE_LIVENESS: z.coerce.boolean().default(false),
  BYPASS_LIVELINESS: z.coerce.boolean().default(false),
  // Local/test: skip email verification for self-registered customers
  AUTO_VERIFY_EMAIL: z.coerce.boolean().default(false),
  // KYC capture policy
  ALLOW_ID_UPLOADS: z.coerce.boolean().default(false),
  ALLOW_KYC_RESET: z.coerce.boolean().default(false),
  // Integrations
  INTEGRATION_TOKENS: z.string().optional(), // JSON array: [{ token: string, scopes: string[] }]
  // Auth hardening
  AUTH_ALLOW_USER_IDS: z.string().optional(), // comma-separated user IDs allowed
  AUTH_ADMIN_USER_IDS: z.string().optional(), // comma-separated admin user IDs
  ADMIN_REGISTRATION_TOKEN: z.string().optional(),
  // Keycloak / PayToday
  KEYCLOAK_BASE_URL: z.url().optional(),
  KEYCLOAK_REALM: z.string().optional(),
  KEYCLOAK_FRONTEND_CLIENT_ID: z.string().optional(),
  KEYCLOAK_FRONTEND_CLIENT_SECRET: z.string().optional(),
  KEYCLOAK_SSO_APP_KEY: z.string().optional(),
  PAYTODAY_FORGOT_PASSWORD_URL: z.string().optional(),
  PAYTODAY_BUSINESS_API_URL: z.string().optional(),
  PAYTODAY_VI: z.string().optional(),
  // JWT
  JWT_SECRET: z.string().min(32).refine(
    (val) => val.length >= 32,
    { message: 'JWT_SECRET must be at least 32 characters long for security' }
  ),
  JWT_SECRET_PREVIOUS: z.string().min(32).optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().default('1h'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('5d'), // Match absolute session limit
  // Email
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM_ADDRESS: z.email().default('noreply@NedAccess.com'),
  EMAIL_PROVIDER: z.string().default('generic'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z.coerce.boolean().default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SMTP_DEBUG: z.coerce.boolean().default(false),
  SENDGRID_API_KEY: z.string().optional(),
  SENDGRID_FROM_EMAIL: z.string().optional(),
  SENDGRID_FROM_NAME: z.string().optional(),
  EMAIL_WRITE_PREVIEWS: z.coerce.boolean().default(false),
  TEST_EMAIL_TO: z.string().optional(),
  ADMIN_EMAILS: z.string().optional(),
  // Debug
  KYC_DEBUG: z.coerce.boolean().default(false),
  // KYC Configuration
  KYC_VALIDITY_DAYS: z.coerce.number().int().positive().default(90),
  ALLOW_AGENT_CLIENT_CREATE: z.coerce.boolean().default(true),
  // KYC Job Queue
  REDIS_URL: z.string().default('redis://localhost:6379'),
  KYC_JOB_TIMEOUT: z.coerce.number().int().positive().default(300000), // 5 minutes
  KYC_RETRY_DELAY_BASE: z.coerce.number().int().positive().default(5000), // 5 seconds
  // Rekognition Face Liveness
  REKOGNITION_LIVENESS_COLLECTION_ID: z.string().optional(),
  // AWS SDK Configuration
  AWS_SDK_RETRY_MODE: z.enum(['standard', 'adaptive']).default('adaptive'),
  AWS_SDK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  AWS_SDK_LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('warn'),
  // CloudWatch (Optional)
  AWS_CLOUDWATCH_ENABLED: z.coerce.boolean().default(false),
  AWS_CLOUDWATCH_NAMESPACE: z.string().default('NedAccess/Production'),
  // URLs / CORS
  FRONTEND_ORIGIN: z.url().optional(),
  FRONTEND_URL: z.string().optional(),
  PAYTODAY_FORMS_URL: z.string().optional(),
  BACKEND_URL: z.string().optional(),
  NEXT_PUBLIC_BACKEND_URL: z.string().optional(),
  NEXT_PUBLIC_API_URL: z.string().optional(),
  // Downloads / certificates
  DOWNLOAD_SIGNING_SECRET: z.string().optional(),
  // HTTPS / SSL
  USE_HTTPS: z.enum(['true', 'false']).default('false').transform(val => val === 'true'),
  SSL_KEY_PATH: z.string().optional(),
  SSL_CERT_PATH: z.string().optional(),
  SSL_CA_PATH: z.string().optional(),
  // CSRF
  CSRF_COOKIE_SECURE: z.coerce.boolean().default(false), // Set to true for HTTPS/production
  // Liveness creds
  USE_DIRECT_CREDS: z.coerce.boolean().default(false),
  // SFTP Configuration (Fallback)
  SFTP_ENABLED: z.coerce.boolean().default(false),
  SFTP_HOST: z.string().optional(),
  SFTP_PORT: z.coerce.number().int().positive().default(22),
  SFTP_USERNAME: z.string().optional(),
  SFTP_PASSWORD: z.string().optional(),
  SFTP_PRIVATE_KEY: z.string().optional(),
  SFTP_ROOT_PATH: z.string().default('/'),
  SFTP_RETRY_INTERVAL_MINUTES: z.coerce.number().int().positive().default(10),
  SFTP_MAX_RETRY_ATTEMPTS: z.coerce.number().int().positive().default(6),
  SFTP_FAILURE_NOTIFICATION_EMAIL: z.email().optional(),
  SFTP_SCHEDULE_POLL_SECONDS: z.coerce.number().int().positive().default(30),
  // Set to true to emit verbose SSH handshake debug logs (use temporarily to diagnose timeouts)
  SFTP_DEBUG: z.coerce.boolean().default(false),
  // SSH handshake ready timeout in ms (default 30s; increase if server is slow to respond)
  SFTP_READY_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  // Nedbank API Configuration
  NEDBANK_API_BASE_URL: z.string().url().optional(),
  NEDBANK_API_KEY: z.string().optional(),
  NEDBANK_API_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  NEDBANK_API_ENABLED: z.coerce.boolean().default(false),
  // Cookie Configuration
  COOKIE_DOMAIN: z.string().optional(), // Domain for cookies in production (e.g., '.example.com')
  // Income Verification
  INCOME_VERIFICATION_ENABLED: z.string().default('true').transform((val) => val.toLowerCase() === 'true'),
  INCOME_VERIFICATION_TOLERANCE_PERCENT: z.coerce.number().min(0).max(100).default(20),
  // Variance above this percent is a bounce-class flag (PENDING_CORRECTION); at or below it, and above
  // INCOME_VERIFICATION_TOLERANCE_PERCENT, it's continue-class (flagged, keeps flowing to RPA/credit).
  INCOME_VERIFICATION_BOUNCE_VARIANCE_PERCENT: z.coerce.number().min(0).default(200),
  // Pay-cycle detection thresholds
  INCOME_VERIFICATION_NORMAL_GAP_MAX_DAYS: z.coerce.number().int().positive().default(32),
  INCOME_VERIFICATION_MISSED_INCOME_GAP_DAYS: z.coerce.number().int().positive().default(45),
  INCOME_VERIFICATION_MIN_CYCLE_GAP_DAYS: z.coerce.number().int().positive().default(20),
  // Outlier exclusion thresholds (salaried applicants only)
  INCOME_VERIFICATION_SOFT_OUTLIER_PERCENT: z.coerce.number().min(0).max(100).default(10),
  INCOME_VERIFICATION_HARD_EXCLUDE_PERCENT: z.coerce.number().min(0).default(100),
  INCOME_VERIFICATION_MIN_MONTHS_AFTER_EXCLUSION: z.coerce.number().int().positive().default(2),
  // Minimum count of unpaid/dishonored debit orders (>=) that triggers a flag
  INCOME_VERIFICATION_UNPAID_DEBIT_ORDER_THRESHOLD: z.coerce.number().int().positive().default(3),
  // Feature flags: disable OCR/KYC workers when AWS unavailable
  OCR_ENABLED: z.coerce.boolean().default(true),
  /**
   * Local demo OCR — skips AWS Textract and synthesizes bank-statement OCR
   * so income verification (and PL vendor/Nedbank flags) can run without AWS.
   * Never enable in production.
   */
  OCR_DEMO_MODE: z.coerce.boolean().default(false),
  KYC_AUTOMATED_ENABLED: z.coerce.boolean().default(true),
  // OCR Queue Configuration
  OCR_QUEUE_CONCURRENCY: z.coerce.number().int().positive().default(5),
  OCR_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1),
  OCR_RATE_LIMIT_DURATION: z.coerce.number().int().positive().default(1000),
  OCR_JOB_TIMEOUT: z.coerce.number().int().positive().default(300000), // 5 minutes
  // Feature flag: disable the credit-check worker (default fallback for system_settings.credit_check_enabled)
  CREDIT_CHECK_ENABLED: z.coerce.boolean().default(true),
  // Credit Check Queue Configuration
  CREDIT_CHECK_JOB_TIMEOUT: z.coerce.number().int().positive().default(300000), // 5 minutes
  CREDIT_CHECK_RETRY_DELAY_BASE: z.coerce.number().int().positive().default(5000), // 5 seconds
  CREDIT_CHECK_STALE_INPROGRESS_MINUTES: z.coerce.number().int().positive().default(15),
  // api_configurations environment row to read Creditinfo host/credentials from.
  // 'QA' (not 'STAGING') to match the Admin > API Configurations UI's QA/PRODUCTION toggle.
  CREDITINFO_ENVIRONMENT: z.string().default('QA'),
});

export type Env = z.infer<typeof EnvSchema>;

export const env: Env = (() => {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error('Invalid environment configuration:', parsed.error.format());
    throw new Error('Environment validation failed. Set required variables in .env');
  }
  return parsed.data;
})();

export const requireEnv = <K extends keyof Env>(key: K): NonNullable<Env[K]> => {
  const value = env[key];
  if (value === undefined || value === null || (typeof value === 'string' && value.length === 0)) {
    throw new Error(`Missing required env var: ${String(key)}`);
  }
  return value as NonNullable<Env[K]> & {};
};


