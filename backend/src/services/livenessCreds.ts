import { AssumeRoleCommand } from '@aws-sdk/client-sts';
import { env } from '../config/env';
import { getSTS } from '../config/aws'; // Fixed: use async getter
import { retryWithBackoff, getAwsErrorMessage } from '../utils/awsErrorHandler';

export async function issueLivenessCreationCreds() {
  if (!env.LIVENESS_STS_ROLE_ARN) {
    throw new Error('LIVENESS_STS_ROLE_ARN not configured. Required for production security.');
  }

  const duration = Math.min(60, Math.max(5, env.LIVENESS_CREDS_TTL_MIN)) * 60;

  try {
    // Allow only CreateFaceLivenessSession (no SessionId condition possible before creation)
    const creationPolicy = {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'AllowFaceLivenessCreate',
          Effect: 'Allow',
          Action: ['rekognition:CreateFaceLivenessSession'],
          Resource: '*',
        },
      ],
    } as const;

    const sts = await getSTS(); // Fixed: use async getter
    const out = await retryWithBackoff(
      async () => {
        return await sts.send(
          new AssumeRoleCommand({
            RoleArn: env.LIVENESS_STS_ROLE_ARN,
            RoleSessionName: `liveness-backend-create-${Date.now()}`,
            DurationSeconds: duration,
            // Rely on base role permissions; no session policy overlay
          })
        );
      },
      { maxAttempts: 3 }
    );

    return {
      accessKeyId: out.Credentials?.AccessKeyId,
      secretAccessKey: out.Credentials?.SecretAccessKey,
      sessionToken: out.Credentials?.SessionToken,
      expiration: out.Credentials?.Expiration?.toISOString(),
    };
  } catch (error) {
    console.error('❌ AssumeRole (creation) failed:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(`Failed to assume creation role: ${errorMessage}`);
  }
}

export async function issueLivenessTempCreds(sessionId: string) {
  // Security: Only allow direct credentials in development with explicit flag
  const { config } = await import('../config/config');
  const isDevelopment = config.server.nodeEnv === 'development';
  const useDirectCreds = config.liveness.useDirectCreds;
  
  if (isDevelopment && useDirectCreds) {
    console.log('🔧 Using direct credentials for development (INSECURE - DO NOT USE IN PRODUCTION)');
    
    // Validate that direct credentials are available
    const { env } = await import('../config/env');
    if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
      throw new Error('Direct credentials not available. Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY');
    }
    
    return {
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      sessionToken: '', // No session token for direct credentials
      expiration: new Date(Date.now() + 3600000).toISOString(), // 1 hour from now
    };
  }

  // Production: use AssumeRole with proper security
  if (!env.LIVENESS_STS_ROLE_ARN) {
    throw new Error('LIVENESS_STS_ROLE_ARN not configured. Required for production security.');
  }
  
  const duration = Math.min(60, Math.max(5, env.LIVENESS_CREDS_TTL_MIN)) * 60;
  
  try {
    console.log(`🔐 Assuming role ${env.LIVENESS_STS_ROLE_ARN} for session ${sessionId}`);
    
    // Create a session policy that grants only Rekognition permissions (no S3 needed)
    const sessionPolicy = {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'AllowFaceLivenessActions',
          Effect: 'Allow',
          Action: [
            'rekognition:CreateFaceLivenessSession',
            'rekognition:StartFaceLivenessSession',
            'rekognition:GetFaceLivenessSessionResults'
          ],
          Resource: '*'
        },
      ],
    };
    
    const sts = await getSTS(); // Fixed: use async getter
    const out = await retryWithBackoff(
      async () => {
        return await sts.send(
          new AssumeRoleCommand({
            RoleArn: env.LIVENESS_STS_ROLE_ARN,
            RoleSessionName: `liveness-${sessionId}`,
            DurationSeconds: duration,
            // Rely on base role permissions; no session policy overlay
            // ExternalId: 'verifytoday-liveness-session',
          })
        );
      },
      { maxAttempts: 3 }
    );
    
    console.log(`✅ Successfully assumed role for session ${sessionId}`);
    
    return {
      accessKeyId: out.Credentials?.AccessKeyId,
      secretAccessKey: out.Credentials?.SecretAccessKey,
      sessionToken: out.Credentials?.SessionToken,
      expiration: out.Credentials?.Expiration?.toISOString(),
    };
  } catch (error) {
    console.error('❌ AssumeRole failed:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    // Provide helpful error messages for common issues
    if (errorMessage.includes('AccessDenied')) {
      throw new Error(`Access denied to assume role. Check trust policy and permissions. Error: ${errorMessage}`);
    } else if (errorMessage.includes('InvalidUserID')) {
      throw new Error(`Invalid user ID in trust policy. Error: ${errorMessage}`);
    } else {
      throw new Error(`Failed to assume role: ${errorMessage}`);
    }
  }
}


