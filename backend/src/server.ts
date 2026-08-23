import app from './app';
import { env } from './config/env';
import { config } from './config/config';
import { AppDataSource } from './config/typeorm.ops';
import { LogsDataSource } from './config/typeorm.logs';
import { scheduleCleanup } from './services/unverifiedUserCleanup';
import { scheduleKycAndTokenCleanup } from './services/kycTokenCleanup';
import { scheduleLogRetentionCleanup } from './services/logRetentionService';
// OCR processing now handled by separate Bull queue worker (textractWorker.ts)
// import { startTextractWorker } from './workers/textractWorker';
import { validateTextractBucket } from './services/s3Lifecycle';
import { getSftpRetryWorker } from './workers/sftpRetryWorker';
import { getOfferExpiryWorker } from './workers/offerExpiryWorker';
import { getIncomeVerificationTimeoutWorker } from './workers/incomeVerificationTimeoutWorker';
import { getSftpScheduleWorker } from './workers/sftpScheduleWorker';
import { getSftpExportQueue } from './config/queue';
import { processSftpExportJob } from './services/sftpExportProcessor';
import { registerAllOrchestrators } from './orchestrators';
import { funeralInsuranceService } from './services/funeralInsuranceService';
import { getSystemSetting } from './queries/systemSettings';

const port = config.server.port;
// In production, default to 0.0.0.0 to allow external connections
// In development, default to 127.0.0.1 for security
const host = process.env.HOST || (config.server.nodeEnv === 'production' ? '0.0.0.0' : '127.0.0.1');

/**
 * Validate critical security configurations at startup
 */
function validateSecurityConfig(): void {
  // Validate JWT secret strength
  if (env.JWT_SECRET.length < 32) {
    console.error('❌ CRITICAL SECURITY ERROR: JWT_SECRET must be at least 32 characters long');
    console.error('   Current length:', env.JWT_SECRET.length);
    console.error('   Please set a strong JWT_SECRET in your environment variables');
    process.exit(1);
  }

  // Warn if JWT secret looks weak (all same characters, common patterns)
  if (env.JWT_SECRET.match(/^(.)\1+$/)) {
    console.warn('⚠️  WARNING: JWT_SECRET appears to be composed of repeated characters');
    console.warn('   Consider using a cryptographically random string');
  }

  if (env.JWT_SECRET.length < 64 && config.server.nodeEnv === 'production') {
    console.warn('⚠️  WARNING: JWT_SECRET is less than 64 characters in production');
    console.warn('   Consider using a longer secret (64+ characters) for enhanced security');
  }

  if (env.JWT_SECRET_PREVIOUS) {
    if (env.JWT_SECRET_PREVIOUS.length < 32) {
      console.error('❌ SECURITY ERROR: JWT_SECRET_PREVIOUS must be at least 32 characters long');
      process.exit(1);
    }
    if (env.JWT_SECRET_PREVIOUS === env.JWT_SECRET) {
      console.warn('⚠️  WARNING: JWT_SECRET_PREVIOUS is identical to JWT_SECRET — rotation has no effect');
    }
    console.log('🔑 JWT key rotation active: JWT_SECRET_PREVIOUS is set, old tokens will still verify');
  }

  console.log('✅ Security configuration validated');
}

async function bootstrap(): Promise<void> {
  // Validate security configuration before starting
  validateSecurityConfig();

  await AppDataSource.initialize();
  // eslint-disable-next-line no-console
  console.log('NedAccess connected');

  await LogsDataSource.initialize();
  // eslint-disable-next-line no-console
  console.log('NedAccess_logs connected');

  // Register all orchestrators for API-driven forms
  registerAllOrchestrators();

  // Load Funeral Insurance API config from DB — environment is controlled by the
  // nedbank_api_environment system_setting (QA or PRODUCTION) so each deployment's
  // database determines which credentials are used, regardless of NODE_ENV.
  const envSetting = await getSystemSetting('nedbank_api_environment').catch(() => null);
  const funeralApiEnvironment = envSetting?.setting_value === 'PRODUCTION' ? 'PRODUCTION' : 'QA';
  funeralInsuranceService.loadConfig(funeralApiEnvironment).catch((err) => {
    console.warn(`⚠️  FuneralInsuranceService config load failed for ${funeralApiEnvironment} (will retry on first request):`, err.message);
  });

  // Schedule cleanup of unverified users (runs every hour)
  // Deletes users who haven't verified their email within 24 hours
  scheduleCleanup(60); // 60 minutes

  // Schedule cleanup of old KYC sessions and expired tokens (runs daily)
  // Cleans up KYC sessions older than 90 days and expired email verification tokens
  scheduleKycAndTokenCleanup(24, 90); // 24 hours, 90 days max age

  // Schedule log retention cleanup (runs daily)
  // Purges operational logs older than log_retention_days_operational (default: 30d)
  // and audit logs older than log_retention_days_audit (default: 90d) — configurable via system_settings
  scheduleLogRetentionCleanup(24);

  // Validate S3 bucket for Textract (async, non-blocking)
  if (env.AWS_TEXTRACT_S3_BUCKET) {
    validateTextractBucket().catch(error => {
      console.warn('⚠️  S3 bucket validation failed:', error.message);
      console.warn('⚠️  Textract async operations may fail. Check AWS_TEXTRACT_S3_BUCKET configuration.');
    });
  }

  // OCR processing now handled by separate Bull queue worker
  // Run as: node dist/workers/textractWorker.js
  // Or via PM2: pm2 start ecosystem.config.js --only ocr-worker-staging
  console.log('📄 OCR processing via Bull queue (run textractWorker separately)');

  // Start offer expiry worker (polls every 5 minutes for personal loan OFFERED rows past expires_at)
  const offerExpiryWorker = getOfferExpiryWorker();
  offerExpiryWorker.start(5);
  console.log('⏳ Offer expiry worker started (poll every 5 minutes)');

  // Start income verification timeout worker (polls every 30 minutes for personal loan
  // SUBMITTED rows whose verification never completed within the Textract job-age window)
  const incomeVerificationTimeoutWorker = getIncomeVerificationTimeoutWorker();
  incomeVerificationTimeoutWorker.start(30);
  console.log('⏳ Income verification timeout worker started (poll every 30 minutes)');

  // Start SFTP retry worker (polls every minute for failed exports)
  if (env.SFTP_ENABLED) {
    const sftpRetryWorker = getSftpRetryWorker();
    sftpRetryWorker.start(1); // Check every minute
    console.log('📤 SFTP retry worker started');

    const sftpScheduleWorker = getSftpScheduleWorker();
    const schedulePollSeconds = env.SFTP_SCHEDULE_POLL_SECONDS ?? 30;
    sftpScheduleWorker.start(schedulePollSeconds);
    console.log(`⏰ SFTP schedule worker started (poll every ${schedulePollSeconds}s)`);

    // Set up SFTP export queue processor
    const sftpQueue = getSftpExportQueue();
    if (sftpQueue) {
      sftpQueue.process(processSftpExportJob);
      console.log('📤 SFTP export queue processor started');
    } else {
      console.warn('⚠️  SFTP export queue not available (Redis not configured), exports will run synchronously');
    }
  } else {
    console.log('📤 SFTP export disabled (SFTP_ENABLED=false)');
  }

  app.listen(port, host, () => {
    // eslint-disable-next-line no-console
    console.log(`Server listening on http://${host}:${port}`);
    if (config.server.nodeEnv !== 'production') {
      try {
        const baseRoutes = ['/', '/healthz', '/__app_routes', '/lookups/__ping'];
        // eslint-disable-next-line no-console
        console.log('Dev routes ready:', baseRoutes.join(', '));
      } catch {
        // ignore
      }
    }
  });
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start server:', err);
  process.exit(1);
});


