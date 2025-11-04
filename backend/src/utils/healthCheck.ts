import { AppDataSource } from '../config/typeorm.ops';
import { LogsDataSource } from '../config/typeorm.logs';
import { env } from '../config/env';
import { promises as fs } from 'fs';
import path from 'path';
import ioredis from 'ioredis';

/**
 * Health Check Utilities
 * Provides functions to check various service dependencies
 */

export interface HealthCheckResult {
  status: 'ok' | 'degraded' | 'error';
  message?: string;
  details?: Record<string, unknown>;
}

/**
 * Check database connectivity
 */
export async function checkDatabaseHealth(): Promise<HealthCheckResult> {
  try {
    const opsOk = AppDataSource.isInitialized || 
      (await AppDataSource.initialize().then(() => true).catch(() => false));
    
    const logsOk = LogsDataSource.isInitialized || 
      (await LogsDataSource.initialize().then(() => true).catch(() => false));
    
    if (!opsOk || !logsOk) {
      return {
        status: 'error',
        message: 'Database connection failed',
        details: { ops: opsOk, logs: logsOk }
      };
    }
    
    // Test with a simple query
    await AppDataSource.query('SELECT TOP 1 1');
    await LogsDataSource.query('SELECT TOP 1 1');
    
    return {
      status: 'ok',
      message: 'Database connections healthy',
      details: { ops: true, logs: true }
    };
  } catch (error: any) {
    return {
      status: 'error',
      message: 'Database check failed',
      details: { error: error.message }
    };
  }
}

/**
 * Check Redis connectivity
 */
export async function checkRedisHealth(): Promise<HealthCheckResult> {
  try {
    if (!env.REDIS_URL) {
      return {
        status: 'ok',
        message: 'Redis not configured (optional)',
        details: { configured: false }
      };
    }
    
    // Create a temporary Redis connection to test
    const redis = new ioredis(env.REDIS_URL, {
      connectTimeout: 5000,
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
    });
    
    // Test connection with PING
    const result = await Promise.race([
      redis.ping(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Redis connection timeout')), 5000))
    ]);
    
    await redis.quit();
    
    if (result === 'PONG') {
      // Mask password in URL for logging
      const maskedUrl = env.REDIS_URL.replace(/:\/\/[^:@]+:([^@]+)@/, '://****:****@');
      
      return {
        status: 'ok',
        message: 'Redis connection healthy',
        details: { url: maskedUrl }
      };
    }
    
    return {
      status: 'error',
      message: 'Redis ping failed',
      details: { result }
    };
  } catch (error: any) {
    return {
      status: 'degraded',
      message: 'Redis unavailable (optional service)',
      details: { error: error.message }
    };
  }
}

/**
 * Check file storage availability
 */
export async function checkStorageHealth(): Promise<HealthCheckResult> {
  try {
    const storageRoot = env.STORAGE_ROOT || 'storage';
    const storagePath = path.isAbsolute(storageRoot) ? storageRoot : path.join(process.cwd(), storageRoot);
    
    // Check if storage directory exists and is writable
    try {
      await fs.access(storagePath, fs.constants.F_OK | fs.constants.W_OK);
      
      // Try to write a test file
      const testFile = path.join(storagePath, `.health-check-${Date.now()}`);
      await fs.writeFile(testFile, 'health-check');
      await fs.unlink(testFile);
      
      // Get storage stats
      const stats = await fs.stat(storagePath);
      
      return {
        status: 'ok',
        message: 'File storage accessible',
        details: {
          path: storagePath,
          readable: true,
          writable: true,
          exists: true,
          isDirectory: stats.isDirectory()
        }
      };
    } catch (error: any) {
      // Try to create directory if it doesn't exist
      if (error.code === 'ENOENT') {
        try {
          await fs.mkdir(storagePath, { recursive: true });
          return {
            status: 'ok',
            message: 'File storage directory created',
            details: { path: storagePath, created: true }
          };
        } catch (createError: any) {
          return {
            status: 'error',
            message: 'File storage directory creation failed',
            details: { path: storagePath, error: createError.message }
          };
        }
      }
      
      return {
        status: 'error',
        message: 'File storage not accessible',
        details: { path: storagePath, error: error.message }
      };
    }
  } catch (error: any) {
    return {
      status: 'error',
      message: 'File storage check failed',
      details: { error: error.message }
    };
  }
}

/**
 * Check AWS services (lightweight check)
 */
export async function checkAwsHealth(): Promise<HealthCheckResult> {
  try {
    // Only check if AWS credentials are configured
    if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
      return {
        status: 'ok',
        message: 'AWS not configured (optional)',
        details: { configured: false }
      };
    }
    
    // Import AWS clients dynamically
    const { getSTS } = await import('../config/aws');
    const { GetCallerIdentityCommand } = await import('@aws-sdk/client-sts');
    
    try {
      const sts = await getSTS();
      const identity = await Promise.race([
        sts.send(new GetCallerIdentityCommand({})),
        new Promise((_, reject) => setTimeout(() => reject(new Error('AWS STS timeout')), 5000))
      ]);
      
      return {
        status: 'ok',
        message: 'AWS services accessible',
        details: {
          account: (identity as any).Account,
          region: env.AWS_REGION
        }
      };
    } catch (error: any) {
      return {
        status: 'degraded',
        message: 'AWS services unavailable (optional)',
        details: { error: error.message }
      };
    }
  } catch (error: any) {
    return {
      status: 'degraded',
      message: 'AWS check failed',
      details: { error: error.message }
    };
  }
}

/**
 * Comprehensive health check
 */
export async function checkOverallHealth(): Promise<{
  status: 'ok' | 'degraded' | 'error';
  checks: Record<string, HealthCheckResult>;
  timestamp: string;
}> {
  const checks: Record<string, HealthCheckResult> = {};
  
  // Run all checks in parallel
  const [db, redis, storage, aws] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(),
    checkStorageHealth(),
    checkAwsHealth()
  ]);
  
  checks.database = db;
  checks.redis = redis;
  checks.storage = storage;
  checks.aws = aws;
  
  // Determine overall status
  // Critical services must be 'ok', optional services can be 'degraded'
  const criticalServices = [db];
  const optionalServices = [redis, aws];
  
  const hasCriticalError = criticalServices.some(c => c.status === 'error');
  const hasCriticalDegraded = criticalServices.some(c => c.status === 'degraded');
  
  let overallStatus: 'ok' | 'degraded' | 'error';
  if (hasCriticalError) {
    overallStatus = 'error';
  } else if (hasCriticalDegraded || optionalServices.some(s => s.status === 'error')) {
    overallStatus = 'degraded';
  } else {
    overallStatus = 'ok';
  }
  
  return {
    status: overallStatus,
    checks,
    timestamp: new Date().toISOString()
  };
}

