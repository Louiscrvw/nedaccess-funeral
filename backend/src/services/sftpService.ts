import SftpClient from 'ssh2-sftp-client';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { sealSecret, openSecret } from './secrets';
import { logger } from '../utils/logger';

export interface SftpTestStep {
  step: string;
  ok: boolean;
  ms: number;
  detail?: string;
}

export interface SftpTestUploadResult {
  success: boolean;
  message: string;
  steps: SftpTestStep[];
}

interface SftpConfig {
  host: string;
  port: number;
  username: string;
  password?: string | undefined;
  privateKey?: string | undefined;
  rootPath: string;
  retryIntervalMinutes?: number | undefined;
  maxRetryAttempts?: number | undefined;
}

/**
 * SFTP Service for managing file uploads to SFTP servers
 */
export class SftpService {
  private client: SftpClient;

  constructor() {
    this.client = new SftpClient();
  }

  /**
   * Get SFTP configuration for a product (DB first, then env fallback)
   */
  async getConfig(productKey: string): Promise<SftpConfig> {
    try {
      // Try DB config first (product-specific or default)
      const configs = await AppDataSource.query(
        `SELECT TOP 1 * FROM sftp_configurations 
         WHERE enabled = 1 AND (product_key = @0 OR product_key IS NULL)
         ORDER BY CASE WHEN product_key = @0 THEN 0 ELSE 1 END`,
        [productKey]
      );

      if (configs.length > 0) {
        const cfg = configs[0];
        logger.info(`Using database SFTP config: ${cfg.name} for product: ${productKey}`);
        
        return {
          host: cfg.host,
          port: cfg.port,
          username: cfg.username,
          password: cfg.use_password_auth ? this.decryptPassword(cfg.password) : undefined,
          privateKey: !cfg.use_password_auth ? this.decryptPrivateKey(cfg.private_key) : undefined,
          rootPath: cfg.root_path,
          retryIntervalMinutes: cfg.retry_interval_minutes,
          maxRetryAttempts: cfg.max_retry_attempts
        };
      }

      // Fallback to .env
      if (!env.SFTP_ENABLED || !env.SFTP_HOST) {
        throw new Error('SFTP not configured in database or environment');
      }

      logger.info(`Using environment SFTP config for product: ${productKey}`);

      return {
        host: env.SFTP_HOST,
        port: env.SFTP_PORT,
        username: env.SFTP_USERNAME!,
        password: env.SFTP_PASSWORD,
        privateKey: env.SFTP_PRIVATE_KEY,
        rootPath: env.SFTP_ROOT_PATH,
        retryIntervalMinutes: env.SFTP_RETRY_INTERVAL_MINUTES,
        maxRetryAttempts: env.SFTP_MAX_RETRY_ATTEMPTS
      };
    } catch (error) {
      logger.error('Failed to get SFTP config', { error, productKey });
      throw error;
    }
  }

  /**
   * Load an SFTP configuration by its primary key.
   *
   * Used by scheduled batch exports where the schedule is explicitly bound to
   * a single sftp_configurations row - we cannot fall back to any other
   * config or to env vars because that would silently send data to the wrong
   * destination.
   */
  async getConfigById(configId: string | number): Promise<SftpConfig & { id: string; name: string; productKey: string | null; failureNotificationEmail: string | null; successNotificationEmail: string | null }> {
    const rows = await AppDataSource.query(
      `SELECT TOP 1 * FROM sftp_configurations WHERE id = @0`,
      [configId]
    );
    if (!rows || rows.length === 0) {
      throw new Error(`SFTP configuration ${configId} not found`);
    }
    const cfg = rows[0];
    if (!cfg.enabled) {
      throw new Error(`SFTP configuration ${cfg.name} (id=${configId}) is disabled`);
    }
    return {
      id: String(cfg.id),
      name: cfg.name,
      productKey: cfg.product_key ?? null,
      host: cfg.host,
      port: cfg.port,
      username: cfg.username,
      password: cfg.use_password_auth ? this.decryptPassword(cfg.password) : undefined,
      privateKey: !cfg.use_password_auth ? this.decryptPrivateKey(cfg.private_key) : undefined,
      rootPath: cfg.root_path,
      retryIntervalMinutes: cfg.retry_interval_minutes,
      maxRetryAttempts: cfg.max_retry_attempts,
      failureNotificationEmail: cfg.failure_notification_email ?? null,
      successNotificationEmail: cfg.success_notification_email ?? null,
    };
  }

  /**
   * Connect to SFTP server
   */
  async connect(config: SftpConfig): Promise<void> {
    const connectConfig: any = {
      host: config.host,
      port: config.port,
      username: config.username,
      // Configurable; default 30s. Raise via SFTP_READY_TIMEOUT_MS if the server
      // is slow to complete the SSH handshake.
      readyTimeout: env.SFTP_READY_TIMEOUT_MS,
      // Explicit algorithm lists prevent the SSH library from proposing legacy
      // algorithms first. When the server has dropped support for older algorithms
      // it may silently close the connection instead of sending an error, which
      // manifests as a handshake timeout. Listing only modern algorithms forces
      // immediate agreement and eliminates that ambiguity.
      algorithms: {
        kex: [
          'curve25519-sha256',
          'curve25519-sha256@libssh.org',
          'ecdh-sha2-nistp256',
          'ecdh-sha2-nistp384',
          'ecdh-sha2-nistp521',
          'diffie-hellman-group-exchange-sha256',
          'diffie-hellman-group14-sha256',
          'diffie-hellman-group16-sha512',
          'diffie-hellman-group18-sha512',
        ],
        serverHostKey: [
          'ssh-ed25519',
          'ecdsa-sha2-nistp256',
          'ecdsa-sha2-nistp384',
          'ecdsa-sha2-nistp521',
          'rsa-sha2-512',
          'rsa-sha2-256',
        ],
        cipher: [
          'aes256-gcm@openssh.com',
          'aes128-gcm@openssh.com',
          'aes256-ctr',
          'aes192-ctr',
          'aes128-ctr',
        ],
        hmac: [
          'hmac-sha2-256-etm@openssh.com',
          'hmac-sha2-512-etm@openssh.com',
          'hmac-sha2-256',
          'hmac-sha2-512',
        ],
      },
    };

    if (config.password) {
      connectConfig.password = config.password;
    } else if (config.privateKey) {
      connectConfig.privateKey = config.privateKey;
    } else {
      throw new Error('Either password or privateKey must be provided for SFTP authentication');
    }

    // SSH-level debug logging — enable with SFTP_DEBUG=true to diagnose handshake
    // failures. Disable in production once the issue is resolved (very verbose).
    if (env.SFTP_DEBUG) {
      connectConfig.debug = (msg: string) => {
        logger.debug(`[SFTP SSH] ${msg}`, { host: config.host, port: config.port });
      };
    }

    try {
      await this.client.connect(connectConfig);
      logger.info(`Connected to SFTP server: ${config.host}:${config.port}`);
    } catch (error) {
      logger.error('Failed to connect to SFTP server', { error, host: config.host, port: config.port });
      throw error;
    }
  }

  /**
   * Upload file to SFTP
   */
  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    try {
      await this.client.put(localPath, remotePath);
      logger.info(`Uploaded file to SFTP`, { localPath, remotePath });
    } catch (error) {
      logger.error('Failed to upload file to SFTP', { error, localPath, remotePath });
      throw error;
    }
  }

  /**
   * Check if connected to SFTP
   */
  isConnected(): boolean {
    return this.client !== null && this.client !== undefined;
  }

  /**
   * Disconnect from SFTP
   */
  async disconnect(): Promise<void> {
    try {
      await this.client.end();
      logger.debug('Disconnected from SFTP server');
    } catch (error) {
      logger.error('Error disconnecting from SFTP', { error });
      // Don't throw, as this is cleanup
    }
  }

  /**
   * Ensure directory exists on SFTP (creates if needed)
   */
  async ensureDirectory(path: string): Promise<void> {
    try {
      const exists = await this.client.exists(path);
      if (!exists) {
        await this.client.mkdir(path, true);
        logger.debug(`Created SFTP directory: ${path}`);
      }
    } catch (err: any) {
      // Ignore if directory already exists
      if (!err.message?.includes('File exists') && !err.message?.includes('EEXIST')) {
        logger.error('Failed to ensure SFTP directory', { error: err, path });
        throw err;
      }
    }
  }

  /**
   * Check whether a remote file exists. Must be called while connected.
   * Returns true for any entry type (file or directory).
   */
  async fileExists(remotePath: string): Promise<boolean> {
    try {
      const result = await this.client.exists(remotePath);
      return !!result;
    } catch {
      return false;
    }
  }

  /**
   * Test SFTP connection
   */
  async testConnection(config: SftpConfig): Promise<{ success: boolean; message: string }> {
    try {
      await this.connect(config);
      await this.disconnect();
      return { success: true, message: 'Connection successful' };
    } catch (error: any) {
      return { success: false, message: error.message || 'Connection failed' };
    }
  }

  /**
   * End-to-end SFTP write probe: connect, ensure a probe directory under
   * rootPath, upload a tiny file, verify it exists, delete it, disconnect.
   *
   * Returns per-step timings so the admin UI can show exactly which step
   * failed (auth vs. permissions vs. write quota vs. pathing). Always cleans
   * up the local tmp dir and best-effort closes the SFTP client.
   */
  async testUpload(config: SftpConfig): Promise<SftpTestUploadResult> {
    const steps: SftpTestStep[] = [];
    const recordOk = (step: string, started: number, detail?: string) => {
      const entry: SftpTestStep = { step, ok: true, ms: Date.now() - started };
      if (detail !== undefined) entry.detail = detail;
      steps.push(entry);
    };
    const recordFail = (step: string, started: number, detail: string) => {
      steps.push({ step, ok: false, ms: Date.now() - started, detail });
    };

    const tmpDir = join(tmpdir(), `sftp-test-${randomBytes(8).toString('hex')}`);
    const localPath = join(tmpDir, 'nedaccess-sftp-probe.txt');
    const remoteFolder = join(config.rootPath || '/', '_healthcheck').replace(/\\/g, '/');
    const remotePath = join(remoteFolder, `nedaccess-test-${Date.now()}.txt`).replace(/\\/g, '/');
    const probeContents = `nedaccess sftp probe @ ${new Date().toISOString()}`;

    let connected = false;

    try {
      await fs.mkdir(tmpDir, { recursive: true });
      await fs.writeFile(localPath, probeContents, 'utf8');

      let started = Date.now();
      try {
        await this.connect(config);
        connected = true;
        recordOk('connect', started, `${config.host}:${config.port}`);
      } catch (err: any) {
        recordFail('connect', started, err?.message || String(err));
        return { success: false, message: 'SFTP connect failed', steps };
      }

      started = Date.now();
      try {
        await this.ensureDirectory(remoteFolder);
        recordOk('ensureDirectory', started, remoteFolder);
      } catch (err: any) {
        recordFail('ensureDirectory', started, err?.message || String(err));
        return { success: false, message: `Cannot create/access ${remoteFolder}`, steps };
      }

      started = Date.now();
      try {
        await this.uploadFile(localPath, remotePath);
        recordOk('upload', started, remotePath);
      } catch (err: any) {
        recordFail('upload', started, err?.message || String(err));
        return { success: false, message: 'Upload failed', steps };
      }

      started = Date.now();
      try {
        const exists = await this.client.exists(remotePath);
        if (!exists) {
          recordFail('verify', started, 'Probe file not found after upload');
          return { success: false, message: 'Verification failed: probe file missing after upload', steps };
        }
        recordOk('verify', started, String(exists));
      } catch (err: any) {
        recordFail('verify', started, err?.message || String(err));
        return { success: false, message: 'Verification failed', steps };
      }

      started = Date.now();
      try {
        await this.client.delete(remotePath);
        recordOk('cleanup', started, remotePath);
      } catch (err: any) {
        // Cleanup failure is reported but does not flip overall success: the
        // important guarantees (write + read-back) already passed. The probe
        // file will be visible to admins on the SFTP server, which is fine.
        recordFail('cleanup', started, err?.message || String(err));
        return {
          success: true,
          message: `Upload round-trip succeeded but probe file ${remotePath} could not be deleted (manual cleanup may be needed).`,
          steps,
        };
      }

      return { success: true, message: 'Upload round-trip succeeded', steps };
    } catch (err: any) {
      logger.error('SFTP testUpload unexpected failure', { error: err });
      return {
        success: false,
        message: err?.message || 'Unexpected upload-test failure',
        steps,
      };
    } finally {
      if (connected) {
        try {
          await this.disconnect();
        } catch {
          /* swallow: disconnect is best-effort cleanup */
        }
      }
      try {
        await fs.rm(tmpDir, { recursive: true, force: true });
      } catch {
        /* swallow: tmp cleanup is best-effort */
      }
    }
  }

  /**
   * Encrypt password for database storage using the platform-wide sealSecret helper
   * (AES-256-GCM, keyed off SECRETS_ENC_KEY). Throws if the env key is missing.
   */
  encryptPassword(password: string): string {
    return sealSecret(password);
  }

  /**
   * Decrypt password from database. Falls back to returning the raw value for
   * legacy plaintext rows (logged) so existing data keeps working until the
   * one-off backfill script (encryptExistingSftpCredentials.ts) runs.
   */
  private decryptPassword(encrypted: string | null): string | undefined {
    if (!encrypted) return undefined;
    try {
      return openSecret(encrypted);
    } catch {
      logger.warn('SFTP password appears unencrypted; treating as plaintext (run encryptExistingSftpCredentials.ts to fix)');
      return encrypted;
    }
  }

  /**
   * Encrypt private key for database storage using the platform-wide sealSecret helper.
   * Throws if SECRETS_ENC_KEY is missing.
   */
  encryptPrivateKey(privateKey: string): string {
    return sealSecret(privateKey);
  }

  /**
   * Decrypt private key from database with the same legacy-plaintext fallback as
   * decryptPassword.
   */
  private decryptPrivateKey(encrypted: string | null): string | undefined {
    if (!encrypted) return undefined;
    try {
      return openSecret(encrypted);
    } catch {
      logger.warn('SFTP private key appears unencrypted; treating as plaintext (run encryptExistingSftpCredentials.ts to fix)');
      return encrypted;
    }
  }
}

