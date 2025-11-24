import SftpClient from 'ssh2-sftp-client';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { logger } from '../utils/logger';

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
   * Connect to SFTP server
   */
  async connect(config: SftpConfig): Promise<void> {
    const connectConfig: any = {
      host: config.host,
      port: config.port,
      username: config.username,
      readyTimeout: 30000,
      retries: 3,
      retry_factor: 2,
      retry_minTimeout: 2000
    };

    if (config.password) {
      connectConfig.password = config.password;
    } else if (config.privateKey) {
      connectConfig.privateKey = config.privateKey;
    } else {
      throw new Error('Either password or privateKey must be provided for SFTP authentication');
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
   * Encrypt password for database storage
   */
  encryptPassword(password: string): string {
    const encryptionKey = env.SFTP_ENCRYPTION_KEY;
    if (!encryptionKey) {
      logger.warn('SFTP_ENCRYPTION_KEY not set, storing password in plain text (not recommended)');
      return password;
    }

    const key = Buffer.from(encryptionKey, 'utf8').subarray(0, 32);
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(password, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
  }

  /**
   * Decrypt password from database
   */
  private decryptPassword(encrypted: string | null): string | undefined {
    if (!encrypted) return undefined;

    const encryptionKey = env.SFTP_ENCRYPTION_KEY;
    if (!encryptionKey) {
      logger.warn('SFTP_ENCRYPTION_KEY not set, treating password as plain text');
      return encrypted;
    }

    try {
      // Ensure encryption key is exactly 32 bytes
      const keyBuffer = Buffer.alloc(32);
      Buffer.from(encryptionKey, 'utf8').copy(keyBuffer);
      
      const parts = encrypted.split(':');
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        logger.warn('Invalid encrypted password format, treating as plain text');
        return encrypted;
      }
      
      const ivBuffer = Buffer.from(parts[0], 'hex');
      const decipher = createDecipheriv('aes-256-cbc', keyBuffer, ivBuffer);
      
      let decrypted: string = decipher.update(parts[1], 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (error) {
      logger.error('Failed to decrypt password', { error });
      throw new Error('Failed to decrypt SFTP password');
    }
  }

  /**
   * Encrypt private key for database storage
   */
  encryptPrivateKey(privateKey: string): string {
    const encryptionKey = env.SFTP_ENCRYPTION_KEY;
    if (!encryptionKey) {
      logger.warn('SFTP_ENCRYPTION_KEY not set, storing private key in plain text (not recommended)');
      return privateKey;
    }

    const key = Buffer.from(encryptionKey, 'utf8').subarray(0, 32);
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(privateKey, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
  }

  /**
   * Decrypt private key from database
   */
  private decryptPrivateKey(encrypted: string | null): string | undefined {
    if (!encrypted) return undefined;

    const encryptionKey = env.SFTP_ENCRYPTION_KEY;
    if (!encryptionKey) {
      logger.warn('SFTP_ENCRYPTION_KEY not set, treating private key as plain text');
      return encrypted;
    }

    try {
      // Ensure encryption key is exactly 32 bytes
      const keyBuffer = Buffer.alloc(32);
      Buffer.from(encryptionKey, 'utf8').copy(keyBuffer);
      
      const parts = encrypted.split(':');
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        logger.warn('Invalid encrypted private key format, treating as plain text');
        return encrypted;
      }
      
      const ivBuffer = Buffer.from(parts[0], 'hex');
      const decipher = createDecipheriv('aes-256-cbc', keyBuffer, ivBuffer);
      
      let decrypted: string = decipher.update(parts[1], 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (error) {
      logger.error('Failed to decrypt private key', { error });
      throw new Error('Failed to decrypt SFTP private key');
    }
  }
}

