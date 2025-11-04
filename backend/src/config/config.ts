import { env } from './env';

function parseIntFromEnv(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseBoolFromEnv(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === 'true';
}

function csvToArray(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map(v => v.trim())
    .filter(Boolean);
}

export const config = {
  // Databases
  database: {
    host: env.OPS_DB_HOST,
    port: env.OPS_DB_PORT || 1433,
    user: env.OPS_DB_USER,
    password: env.OPS_DB_PASS,
    name: env.OPS_DB_NAME,
  },

  loggingDatabase: {
    host: env.LOGS_DB_HOST,
    port: env.LOGS_DB_PORT || 1433,
    user: env.LOGS_DB_USER,
    password: env.LOGS_DB_PASS,
    name: env.LOGS_DB_NAME,
  },

  // Auth / JWT / Keycloak
  jwt: {
    secret: env.JWT_SECRET,
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  },

  keycloak: {
    baseUrl: env.KEYCLOAK_BASE_URL || '',
    realm: env.KEYCLOAK_REALM || '',
    frontendClientId: env.KEYCLOAK_FRONTEND_CLIENT_ID || '',
    frontendClientSecret: env.KEYCLOAK_FRONTEND_CLIENT_SECRET || '',
    forgotPasswordUrl: env.PAYTODAY_FORGOT_PASSWORD_URL || '',
    businessApiUrl: env.PAYTODAY_BUSINESS_API_URL || '',
    vi: env.PAYTODAY_VI || '',
  },

  // Email (generic API + optional SMTP/SendGrid compatibility fields)
  email: {
    provider: env.EMAIL_PROVIDER,
    apiKey: env.EMAIL_API_KEY || '',
    fromAddress: env.EMAIL_FROM_ADDRESS,
    smtp: {
      host: env.SMTP_HOST || '',
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER || '',
      password: env.SMTP_PASS || '',
      from: env.SMTP_FROM || '',
      debug: env.SMTP_DEBUG,
    },
    sendgrid: {
      apiKey: env.SENDGRID_API_KEY || '',
      fromEmail: env.SENDGRID_FROM_EMAIL || '',
      fromName: env.SENDGRID_FROM_NAME || '',
    },
    writePreviews: env.EMAIL_WRITE_PREVIEWS,
    testEmailTo: env.TEST_EMAIL_TO || '',
    adminEmails: csvToArray(env.ADMIN_EMAILS),
  },

  // URLs / CORS
  urls: {
    frontend: env.FRONTEND_URL || env.FRONTEND_ORIGIN || '',
    paytodayForms: env.PAYTODAY_FORMS_URL || '',
    backend: env.BACKEND_URL || '',
    nextPublicBackend: env.NEXT_PUBLIC_BACKEND_URL || '',
    nextPublicApi: env.NEXT_PUBLIC_API_URL || '',
    corsAllowedOrigins: env.FRONTEND_ORIGIN || '',
    publicVerify: env.PUBLIC_VERIFY_URL || '',
  },

  // Server
  server: {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    apiName: 'VerifyToday API',
  },

  // HTTPS / SSL
  https: {
    enabled: env.USE_HTTPS,
    keyPath: env.SSL_KEY_PATH,
    certPath: env.SSL_CERT_PATH,
    caPath: env.SSL_CA_PATH,
  },

  // AWS
  aws: {
    region: env.AWS_REGION,
    accessKeyId: env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY || '',
    textractBucket: env.AWS_TEXTRACT_S3_BUCKET || '',
    useTextractQueries: env.USE_TEXTRACT_QUERIES,
    deleteSourceAfterAnalysis: env.DELETE_SOURCE_AFTER_ANALYSIS,
  },

  // Storage / Files
  storage: {
    root: env.STORAGE_ROOT,
    maxFileMb: env.FILE_MAX_MB,
    filePathEncryptionKey: env.FILE_PATH_ENC_KEY || '',
    secretsEncryptionKey: env.SECRETS_ENC_KEY || '',
  },

  // Certificates / Downloads
  certificates: {
    publicVerifyUrl: env.PUBLIC_VERIFY_URL || '',
    signingSecret: env.CERTIFICATE_SIGNING_SECRET || '',
    downloadSigningSecret: env.DOWNLOAD_SIGNING_SECRET || env.CERTIFICATE_SIGNING_SECRET || '',
  },

  // KYC Policies and thresholds
  kyc: {
    maxSyncPages: env.KYC_MAX_SYNC_PAGES,
    faceMatchThreshold: env.FACE_MATCH_THRESHOLD,
    faceMatchIdThreshold: env.FACE_MATCH_ID_THRESHOLD,
    maxAttemptsPerDay: env.KYC_MAX_ATTEMPTS_PER_DAY,
    ageMismatchYears: env.AGE_MISMATCH_YEARS,
    livenessMode: env.LIVENESS_MODE,
    addressMaxAgeDays: env.ADDRESS_MAX_AGE_DAYS,
    bankMinCoverageDays: env.BANK_MIN_COVERAGE_DAYS,
    validityDays: env.KYC_VALIDITY_DAYS,
    allowIdUploads: env.ALLOW_ID_UPLOADS,
    debug: env.KYC_DEBUG,
  },

  // Face Liveness (Rekognition)
  liveness: {
    s3Bucket: env.LIVENESS_S3_BUCKET || '',
    kmsKeyId: env.LIVENESS_KMS_KEY_ID || '',
    stsRoleArn: env.LIVENESS_STS_ROLE_ARN || '',
    credsTtlMin: env.LIVENESS_CREDS_TTL_MIN,
    passThreshold: env.LIVENESS_PASS_THRESHOLD,
    bypass: env.BYPASS_LIVELINESS,
    collectionId: env.REKOGNITION_LIVENESS_COLLECTION_ID || env.REKOGNITION_COLLECTION_ID || '',
    useDirectCreds: env.USE_DIRECT_CREDS,
  },

  // Integrations / API Keys / Auth hardening
  auth: {
    allowUserIds: csvToArray(env.AUTH_ALLOW_USER_IDS),
    adminUserIds: csvToArray(env.AUTH_ADMIN_USER_IDS),
    adminRegistrationToken: env.ADMIN_REGISTRATION_TOKEN || '',
    integrationTokensJson: env.INTEGRATION_TOKENS || '',
  },

  // Legacy support / compatibility
  apiUrl: env.NEXT_PUBLIC_API_URL || env.FRONTEND_ORIGIN || '',
};

export type AppConfig = typeof config;


