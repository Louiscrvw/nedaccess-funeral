import { Request, Response } from 'express';
import { LogsDataSource } from '../config/typeorm.logs';
import { ApiKeyRequestLog } from '../entities/logs/ApiKeyRequestLog';
import { config } from '../config/config';
import crypto from 'crypto';

/**
 * Logs API key requests to the logs database
 * IMPORTANT: This ONLY logs third-party API key requests, NOT regular auth
 * PII Protection: Hashes IP addresses, removes sensitive data from URLs
 */

interface ApiKeyLogData {
  apiKeyId: number | null;
  apiKeyPrefix: string | null;
  apiKeyName: string;
  scopes: string[];
}

/**
 * Middleware to log API key requests
 * MUST be placed AFTER requireIntegrationScope middleware
 */
export function logApiKeyRequest(req: Request, res: Response, next: Function) {
  // Only log if this is an API key authenticated request
  const apiKeyData = (req as any).apiKey as ApiKeyLogData | undefined;
  
  if (!apiKeyData) {
    return next(); // Not an API key request, skip logging
  }

  const startTime = Date.now();
  const originalSend = res.send.bind(res);
  let responseBody: any;

  // Capture response
  res.send = function (body: any): Response {
    responseBody = body;
    return originalSend(body);
  };

  // Log after response is sent
  res.on('finish', async () => {
    try {
      const responseTime = Date.now() - startTime;
      const isError = res.statusCode >= 400;

      // Sanitize endpoint (remove IDs that could be PII)
      const sanitizedEndpoint = sanitizeEndpoint(req.path);

      // Hash IP address (don't store actual IP)
      const ipHash = req.ip ? hashIp(req.ip) : null;

      // Extract country from headers if available (e.g., from Cloudflare)
      const ipCountry = extractCountryCode(req);

      // Sanitize user agent (truncate, remove potential PII)
      const userAgent = sanitizeUserAgent(req.get('user-agent'));

      // Extract IDs from request (application_id, user_id) without storing actual data
      const { applicationId, userId } = extractRequestContext(req);

      // Extract error details (sanitized)
      const { errorCode, errorMessage } = extractErrorDetails(responseBody, res.statusCode);

      // Determine which scope was used for this request
      const scopeUsed = determineScopeUsed(req.path, req.method);

      // Get rate limit info if available
      const rateLimited = res.getHeader('X-RateLimit-Remaining') === '0';
      const requestsRemaining = res.getHeader('X-RateLimit-Remaining') 
        ? parseInt(res.getHeader('X-RateLimit-Remaining') as string) 
        : null;

      const logEntry = new ApiKeyRequestLog();
      logEntry.apiKeyId = apiKeyData.apiKeyId;
      logEntry.apiKeyPrefix = apiKeyData.apiKeyPrefix;
      logEntry.apiKeyName = apiKeyData.apiKeyName;
      logEntry.method = req.method;
      logEntry.endpoint = sanitizedEndpoint;
      logEntry.scopeUsed = scopeUsed;
      logEntry.statusCode = res.statusCode;
      logEntry.responseTimeMs = responseTime;
      logEntry.responseSizeBytes = responseBody ? Buffer.byteLength(JSON.stringify(responseBody)) : null;
      logEntry.ipAddressHash = ipHash;
      logEntry.ipCountry = ipCountry;
      logEntry.userAgent = userAgent;
      logEntry.applicationId = applicationId;
      logEntry.userId = userId;
      logEntry.isError = isError;
      logEntry.errorCode = errorCode;
      logEntry.errorMessage = errorMessage;
      logEntry.rateLimited = rateLimited;
      logEntry.requestsRemaining = requestsRemaining;
      logEntry.environment = config.server.nodeEnv;
      logEntry.serverInstance = process.env.HOSTNAME || 'unknown';

      // Save to logs database
      const logsRepo = LogsDataSource.getRepository(ApiKeyRequestLog);
      await logsRepo.save(logEntry);

    } catch (error) {
      // Don't fail the request if logging fails
      console.error('❌ Failed to log API key request:', error);
    }
  });

  next();
}

/**
 * Hash IP address using SHA-256
 * This allows us to track unique IPs without storing actual IPs
 */
function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(ip).digest('hex').substring(0, 45);
}

/**
 * Sanitize endpoint to remove potential PII
 * Examples:
 *   /integrations/applications/123/details -> /integrations/applications/:id/details
 *   /integrations/users/abc-123-def/kyc -> /integrations/users/:id/kyc
 */
function sanitizeEndpoint(path: string): string {
  return path
    // Replace numeric IDs
    .replace(/\/\d+/g, '/:id')
    // Replace UUIDs
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    // Replace email addresses
    .replace(/\/[^\s@]+@[^\s@]+\.[^\s@]+/g, '/:email')
    // Truncate to max length
    .substring(0, 500);
}

/**
 * Extract country code from request headers
 * Supports Cloudflare, AWS CloudFront, Azure, etc.
 */
function extractCountryCode(req: Request): string | null {
  return req.get('cf-ipcountry') || // Cloudflare
         req.get('cloudfront-viewer-country') || // AWS CloudFront
         req.get('x-azure-clientip-country') || // Azure
         null;
}

/**
 * Sanitize user agent (remove potential PII, truncate)
 */
function sanitizeUserAgent(userAgent?: string): string | null {
  if (!userAgent) return null;
  
  // Remove email addresses from user agent (some bots include them)
  let sanitized = userAgent.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]');
  
  // Truncate to max length
  return sanitized.substring(0, 200);
}

/**
 * Extract request context (application_id, user_id) from request
 * WITHOUT storing actual user data
 */
function extractRequestContext(req: Request): { applicationId: number | null; userId: string | null } {
  let applicationId: number | null = null;
  let userId: string | null = null;

  // Extract application ID from URL params
  if (req.params.applicationId) {
    const parsed = parseInt(req.params.applicationId);
    if (!isNaN(parsed)) {
      applicationId = parsed;
    }
  }

  // Extract user ID from URL params (UUID only, not email)
  if (req.params.userId && isUuid(req.params.userId)) {
    userId = req.params.userId;
  }

  // Extract from body (for POST/PUT requests)
  if (req.body?.application_id) {
    const parsed = parseInt(req.body.application_id);
    if (!isNaN(parsed)) {
      applicationId = parsed;
    }
  }

  return { applicationId, userId };
}

/**
 * Check if string is a valid UUID
 */
function isUuid(str: string): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(str);
}

/**
 * Extract error details from response (sanitized)
 */
function extractErrorDetails(responseBody: any, statusCode: number): { errorCode: string | null; errorMessage: string | null } {
  if (statusCode < 400) {
    return { errorCode: null, errorMessage: null };
  }

  let errorCode: string | null = null;
  let errorMessage: string | null = null;

  if (responseBody && typeof responseBody === 'object') {
    try {
      const parsed = typeof responseBody === 'string' ? JSON.parse(responseBody) : responseBody;
      errorCode = parsed.error || parsed.code || null;
      errorMessage = sanitizeErrorMessage(parsed.message || parsed.error || null);
    } catch (e) {
      // Failed to parse, ignore
    }
  }

  return { errorCode, errorMessage };
}

/**
 * Sanitize error message to remove PII
 */
function sanitizeErrorMessage(message: string | null): string | null {
  if (!message) return null;

  // Remove email addresses
  let sanitized = message.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]');
  
  // Remove phone numbers (basic pattern)
  sanitized = sanitized.replace(/\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g, '[phone]');
  
  // Remove UUIDs
  sanitized = sanitized.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]');
  
  // Truncate
  return sanitized.substring(0, 500);
}

/**
 * Determine which scope was used for this request
 */
function determineScopeUsed(path: string, method: string): string | null {
  // Map endpoints to scopes
  if (path.includes('/integrations/applications')) {
    if (method === 'GET') return 'applications:read';
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') return 'applications:write';
  }
  
  if (path.includes('/integrations/users')) {
    if (method === 'GET') return 'users:read';
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') return 'users:write';
  }

  if (path.includes('/integrations/documents')) {
    return 'documents:read';
  }

  return null;
}

/**
 * Query API key logs with filters
 */
export async function getApiKeyLogs(filters: {
  apiKeyId?: number;
  startDate?: Date;
  endDate?: Date;
  statusCode?: number;
  isError?: boolean;
  endpoint?: string;
  limit?: number;
  offset?: number;
}) {
  const repo = LogsDataSource.getRepository(ApiKeyRequestLog);
  const query = repo.createQueryBuilder('log');

  if (filters.apiKeyId) {
    query.andWhere('log.api_key_id = @0', [filters.apiKeyId]);
  }

  if (filters.startDate) {
    query.andWhere('log.timestamp >= @1', [filters.startDate]);
  }

  if (filters.endDate) {
    query.andWhere('log.timestamp <= @2', [filters.endDate]);
  }

  if (filters.statusCode) {
    query.andWhere('log.status_code = @3', [filters.statusCode]);
  }

  if (filters.isError !== undefined) {
    query.andWhere('log.is_error = @4', [filters.isError ? 1 : 0]);
  }

  if (filters.endpoint) {
    query.andWhere('log.endpoint LIKE @5', [`%${filters.endpoint}%`]);
  }

  query.orderBy('log.timestamp', 'DESC');

  if (filters.limit) {
    query.take(filters.limit);
  }

  if (filters.offset) {
    query.skip(filters.offset);
  }

  const [logs, total] = await query.getManyAndCount();

  return { logs, total };
}

/**
 * Get API key usage statistics
 */
export async function getApiKeyStats(apiKeyId: number, days: number = 30) {
  const repo = LogsDataSource.getRepository(ApiKeyRequestLog);
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const stats = await repo.createQueryBuilder('log')
    .select('COUNT(*)', 'totalRequests')
    .addSelect('SUM(CASE WHEN log.is_error = 1 THEN 1 ELSE 0 END)', 'errorCount')
    .addSelect('AVG(log.response_time_ms)', 'avgResponseTime')
    .addSelect('MAX(log.response_time_ms)', 'maxResponseTime')
    .addSelect('SUM(log.response_size_bytes)', 'totalBandwidth')
    .where('log.api_key_id = @0', [apiKeyId])
    .andWhere('log.timestamp >= @1', [startDate])
    .getRawOne();

  return {
    totalRequests: parseInt(stats.totalRequests) || 0,
    errorCount: parseInt(stats.errorCount) || 0,
    successRate: stats.totalRequests > 0 
      ? ((stats.totalRequests - stats.errorCount) / stats.totalRequests * 100).toFixed(2) + '%'
      : '0%',
    avgResponseTime: stats.avgResponseTime ? Math.round(stats.avgResponseTime) : 0,
    maxResponseTime: stats.maxResponseTime || 0,
    totalBandwidth: stats.totalBandwidth ? Math.round(stats.totalBandwidth / 1024 / 1024) : 0, // MB
    period: `${days} days`,
  };
}

