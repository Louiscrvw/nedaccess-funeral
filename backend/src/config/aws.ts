import { RekognitionClient } from '@aws-sdk/client-rekognition';
import { TextractClient } from '@aws-sdk/client-textract';
import { S3Client } from '@aws-sdk/client-s3';
import { STSClient, AssumeRoleCommand } from '@aws-sdk/client-sts';
import { env } from './env';
import { AppDataSource } from './typeorm.ops';
import { openSecret } from '../services/secrets';

// AWS SDK v3 retry configuration
// Note: AWS SDK v3 expects maxAttempts directly in client config
// The SDK uses its built-in retry strategy with exponential backoff by default

if (!env.AWS_REGION || env.AWS_REGION.length === 0) {
  throw new Error('AWS_REGION is required');
}

interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

let cachedCredentials: AwsCredentials | null = null;
let credentialsCacheTime = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function loadAwsCredentials(): Promise<AwsCredentials | null> {
  const now = Date.now();
  
  // Return cached credentials if still valid
  if (cachedCredentials && (now - credentialsCacheTime) < CACHE_TTL) {
    return cachedCredentials;
  }

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Load active AWS credentials from database
    const rows = await AppDataSource.query(
      'SELECT TOP 1 access_key_id, secret_access_key, region FROM aws_credentials WHERE is_active=1 ORDER BY rotated_at DESC'
    );

    if (rows.length === 0) {
      console.warn('No active AWS credentials found in database, falling back to environment variables');
      return null;
    }

    const row = rows[0];
    const credentials: AwsCredentials = {
      accessKeyId: String(row.access_key_id),
      secretAccessKey: openSecret(String(row.secret_access_key)),
      region: String(row.region),
    };

    // Cache the credentials
    cachedCredentials = credentials;
    credentialsCacheTime = now;

    return credentials;
  } catch (error) {
    console.error('Failed to load AWS credentials from database:', error);
    return null;
  }
}

async function getBaseConfig(): Promise<Record<string, unknown>> {
  const credentials = await loadAwsCredentials();
  
  const baseConfig: Record<string, unknown> = {
    region: credentials?.region || env.AWS_REGION,
    // AWS SDK v3 retry configuration - only set if explicitly defined
    maxAttempts: env.AWS_SDK_MAX_ATTEMPTS || 3,
    // Request handler configuration
    requestHandler: {
      connectionTimeout: 5000,
      socketTimeout: 30000,
    },
  };

  // Add logging for debug mode
  if (env.AWS_SDK_LOG_LEVEL === 'debug') {
    baseConfig.logger = console;
  }

  if (credentials) {
    baseConfig.credentials = {
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
    };
  } else if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
    // Fallback to environment variables
    baseConfig.credentials = {
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    };
  }

  return baseConfig;
}

async function getTextractCredentials(): Promise<Record<string, unknown>> {
  const baseConfig = await getBaseConfig();
  
  // If TEXTRACT_ROLE_ARN is set, assume role for Textract
  if (env.TEXTRACT_ROLE_ARN) {
    try {
      const stsClient = new STSClient(baseConfig);
      const assumeRoleResult = await stsClient.send(new AssumeRoleCommand({
        RoleArn: env.TEXTRACT_ROLE_ARN,
        RoleSessionName: 'textract-session',
        DurationSeconds: 3600, // 1 hour
      }));

      if (assumeRoleResult.Credentials) {
        return {
          region: baseConfig.region,
          credentials: {
            accessKeyId: assumeRoleResult.Credentials.AccessKeyId!,
            secretAccessKey: assumeRoleResult.Credentials.SecretAccessKey!,
            sessionToken: assumeRoleResult.Credentials.SessionToken!,
          },
        };
      }
    } catch (error) {
      console.error('Failed to assume role for Textract:', error);
      console.warn('Falling back to base credentials for Textract');
    }
  }

  return baseConfig;
}

// Initialize clients with database credentials
let rekognition: RekognitionClient | null = null;
let textract: TextractClient | null = null;
let s3: S3Client | null = null;
let sts: STSClient | null = null;

let initializationPromise: Promise<void> | null = null;

async function initializeAwsClients() {
  const baseConfig = await getBaseConfig();
  const textractConfig = await getTextractCredentials();

  // Initialize clients with enhanced configuration
  rekognition = new RekognitionClient(baseConfig);
  textract = new TextractClient(textractConfig);
  s3 = new S3Client(baseConfig);
  sts = new STSClient(baseConfig);

  // Log initialization status
  const hasCredentials = !!(baseConfig as any).credentials;
  const maxAttempts = (baseConfig as any).maxAttempts || 3;

  if (hasCredentials) {
    // eslint-disable-next-line no-console
    console.log(`✅ AWS SDK initialized: region=${baseConfig.region}, maxAttempts=${maxAttempts}`);
    console.log('✅ Loaded AWS credentials from database or env');
  } else {
    console.warn('⚠️  No AWS credentials found in database or env - AWS services will fail');
  }
}

// Initialize clients immediately and cache the promise
initializationPromise = initializeAwsClients().catch(error => {
  console.error('❌ Failed to initialize AWS clients:', error);
  throw error;
});

// Ensure clients are initialized before use
async function ensureInitialized() {
  if (initializationPromise) {
    await initializationPromise;
  }
}

// Export getters that ensure initialization
export async function getRekognition(): Promise<RekognitionClient> {
  await ensureInitialized();
  if (!rekognition) {
    throw new Error('Rekognition client not initialized');
  }
  return rekognition;
}

export async function getTextract(): Promise<TextractClient> {
  await ensureInitialized();
  if (!textract) {
    throw new Error('Textract client not initialized');
  }
  return textract;
}

export async function getS3(): Promise<S3Client> {
  await ensureInitialized();
  if (!s3) {
    throw new Error('S3 client not initialized');
  }
  return s3;
}

export async function getSTS(): Promise<STSClient> {
  await ensureInitialized();
  if (!sts) {
    throw new Error('STS client not initialized');
  }
  return sts;
}

/**
 * Get the AWS region from the database (aws_credentials table), falling back to env.
 * Reuses the existing 5-minute cachedCredentials — no extra DB calls.
 */
export async function getRegion(): Promise<string> {
  const credentials = await loadAwsCredentials();
  return credentials?.region || env.AWS_REGION;
}

// Legacy exports for backward compatibility (deprecated)
export { rekognition, textract, s3, sts };

export async function refreshAwsClients(): Promise<void> {
  // Clear cache so next load re-queries DB
  cachedCredentials = null;
  credentialsCacheTime = 0;
  await initializeAwsClients();
}


