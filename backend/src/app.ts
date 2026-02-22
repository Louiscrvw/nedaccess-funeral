import express, { Application } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { config } from './config/config';
import { errorHandler } from './middleware/error';
import routes from './routes';
import lookups from './routes/lookups';
import swaggerUi from 'swagger-ui-express';
import openapi from './docs/openapi';
import cookieParser from 'cookie-parser';
import { requestLogger } from './middleware/logger';
import { conditionalCsrfProtection, csrfProtection, csrfErrorHandler } from './middleware/csrf';
import { correlationIdMiddleware } from './middleware/correlationId';
import { requireAuth } from './middleware/auth';
import { checkMaintenanceMode } from './middleware/maintenance';

const app: Application = express();
// Correlation ID middleware (very early in chain, before logging)
app.use(correlationIdMiddleware);

// Request logging (early in the chain)
app.use(requestLogger);

// Behind Nginx, trust X-Forwarded-* headers for correct req.ip/protocol
app.set('trust proxy', 1);

// Strict security headers with Helmet
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: [
          "'self'",
          ...((config.urls.corsAllowedOrigins || '').split(',').map(s => s.trim()).filter(Boolean)),
          ...(config.urls.frontend ? [config.urls.frontend] : [])
        ],
        frameSrc: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.server.nodeEnv === 'production' ? [] : null,
      },
    },
    hsts: {
      maxAge: 31536000, // 1 year
      includeSubDomains: true,
      preload: true,
    },
    noSniff: true,
    xssFilter: true,
    hidePoweredBy: true,
  })
);
// CORS configuration
const corsOptions = {
  origin: function (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) {
    const timestamp = new Date().toISOString();
    
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) {
      console.log(`🌐 [${timestamp}] CORS: No origin header - allowing request`);
      return callback(null, true);
    }
    
    console.log(`🌐 [${timestamp}] CORS Check: origin="${origin}", NODE_ENV="${config.server.nodeEnv}", corsAllowedOrigins="${config.urls.corsAllowedOrigins}"`);
    
    // In development, allow common frontend origins
    if (config.server.nodeEnv === 'development') {
      const allowedOrigins = [
        'http://localhost:3000',
        'http://localhost:3001', 
        'http://localhost:5173',
        'http://localhost:8080',
        'http://127.0.0.1:3000',
        'http://127.0.0.1:3001',
        'http://127.0.0.1:5173',
        'http://127.0.0.1:8080'
      ];
      
      if (allowedOrigins.includes(origin)) {
        console.log(`✅ [${timestamp}] CORS: Development origin allowed: ${origin}`);
        return callback(null, true);
      }
    }
    
    // In production, use the configured FRONTEND_ORIGIN
    if (config.urls.corsAllowedOrigins) {
      const allowed = (config.urls.corsAllowedOrigins || '')
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean);
      const originToCheck = (origin || '').toLowerCase();
      if (allowed.includes(originToCheck)) {
        console.log(`✅ [${timestamp}] CORS: Production origin allowed: ${origin}`);
        return callback(null, true);
      } else {
        console.log(`❌ [${timestamp}] CORS: Origin mismatch - expected one of: "${allowed.join(', ')}", got: "${origin}"`);
      }
    } else {
      console.log(`❌ [${timestamp}] CORS: No corsAllowedOrigins configured`);
    }
    
    // Default: allow all origins in development, deny in production
    if (config.server.nodeEnv === 'development') {
      console.log(`✅ [${timestamp}] CORS: Development fallback allowed: ${origin}`);
      return callback(null, true);
    }
    
    console.log(`❌ [${timestamp}] CORS: Request denied for origin: ${origin}`);
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'X-CSRF-Token', 'CSRF-Token'],
  exposedHeaders: ['X-Total-Count']
};

app.use(cors(corsOptions));

// Log server configuration on startup
console.log(`🚀 Server Configuration:`);
console.log(`   NODE_ENV: ${config.server.nodeEnv}`);
console.log(`   Port: ${config.server.port}`);
console.log(`   CORS Allowed Origins: ${config.urls.corsAllowedOrigins || 'none configured'}`);
console.log(`   Frontend URL: ${config.urls.frontend || 'none configured'}`);
console.log(`   Backend URL: ${config.urls.backend || 'none configured'}`);

// CORS debugging middleware (development only)
if (config.server.nodeEnv === 'development') {
  app.use((req, res, next) => {
    console.log(`🌐 CORS Debug: ${req.method} ${req.path} - Origin: ${req.headers.origin || 'none'}`);
    next();
  });
}

// Whitelisted IPs (skip rate limiting entirely)
const RATE_LIMIT_WHITELIST = [
  '163.201.226.52', // Nedbank corporate network
];

// Global rate limiter - very permissive to handle corporate networks sharing IPs
// Route-specific limiters handle per-user/per-session limiting
app.use(
  rateLimit({
    windowMs: 60 * 1000, // 1 minute window
    max: 300, // 300 requests per minute per IP (allows multiple users behind NAT)
    standardHeaders: true,
    legacyHeaders: false,
    validate: { ip: false }, // Disable IPv6 validation to prevent ERR_ERL_KEY_GEN_IPV6
    // Use user ID if authenticated, otherwise fall back to IP
    keyGenerator: (req) => {
      // If user is authenticated (cookie parsed later), use a combination
      // For now, just use IP - route-specific limiters will handle per-user
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      // Strip port number if present (IPv4/IPv6 compatibility)
      return ip.replace(/:\d+[^:]*$/, '');
    },
    skip: (req) => {
      // Skip rate limiting for health checks
      if (req.path === '/healthz' || req.path === '/readyz') return true;
      // Skip rate limiting for whitelisted IPs (corporate networks)
      const clientIp = req.ip || req.socket.remoteAddress || '';
      return RATE_LIMIT_WHITELIST.some(ip => clientIp.includes(ip));
    },
    message: {
      error: 'rate_limit_exceeded',
      message: 'Too many requests. Please try again in a moment.',
    }
  })
);
// Match reverse proxy body limits (configured on Nginx)
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser());

// CSRF Protection (conditional - exempts API keys and public endpoints)
app.use(conditionalCsrfProtection);

// Enhanced request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  const timestamp = new Date().toISOString();
  const hasCookie = req.cookies?.accessToken ? 'y' : 'n';
  const origin = req.headers.origin || 'none';
  const userAgent = req.headers['user-agent'] || 'unknown';
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  
  // Log incoming request details
  console.log(`📥 [${timestamp}] ${req.method} ${req.path} - Origin: ${origin}, IP: ${ip}, User-Agent: ${userAgent.substring(0, 50)}...`);
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    const userId = req.user?.id || 'anon';
    const status = res.statusCode;
    const method = req.method;
    const path = req.path;
    const contentLength = res.get('Content-Length') || '0';
    
    // Enhanced response logging
    const statusEmoji = status >= 200 && status < 300 ? '✅' : status >= 400 ? '❌' : '⚠️';
    console.log(`${statusEmoji} [${timestamp}] ${status} ${duration}ms ${method} ${path} uid=${userId} cookie=${hasCookie} size=${contentLength}B`);
    
    // Log CORS headers in response
    const corsOrigin = res.get('Access-Control-Allow-Origin');
    if (corsOrigin) {
      console.log(`🌐 [${timestamp}] CORS Response: Access-Control-Allow-Origin=${corsOrigin}`);
    }
  });
  
  next();
});

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Comprehensive health check endpoint (includes all dependencies)
app.get('/healthz/detailed', async (_req, res) => {
  try {
    const { checkOverallHealth } = await import('./utils/healthCheck');
    const health = await checkOverallHealth();
    
    const httpStatus = health.status === 'ok' ? 200 : health.status === 'degraded' ? 503 : 500;
    
    res.status(httpStatus).json(health);
  } catch (error: any) {
    res.status(500).json({
      status: 'error',
      error: config.server.nodeEnv === 'production' 
        ? 'Health check failed' 
        : error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// AWS Services Health Check (admin/ops only - INTERNAL USE)
// SECURITY: This endpoint should only be used for internal monitoring
// Sensitive AWS account details are NOT exposed to frontend
app.get('/healthz/aws', requireAuth, async (req, res) => {
  try {
    // Require admin or ops role for this internal diagnostic endpoint
    const userRoles = req.user?.roles || [];
    if (!userRoles.includes('admin') && !userRoles.includes('ops')) {
      return res.status(403).json({ 
        error: 'forbidden',
        message: 'This endpoint is restricted to admin/ops users only'
      });
    }

    // Import required services
    const { getRekognition, getTextract, getS3, getSTS } = await import('./config/aws');
    const { ListBucketsCommand } = await import('@aws-sdk/client-s3');
    const { GetCallerIdentityCommand } = await import('@aws-sdk/client-sts');

    const results: Record<string, any> = {};

    // Test STS (identity) - DO NOT expose sensitive details to frontend
    try {
      const sts = await getSTS();
      const identity = await sts.send(new GetCallerIdentityCommand({}));
      results.sts = {
        status: 'ok',
        // Sensitive data removed for security - only status returned
        // account: identity.Account,  // REMOVED: AWS account ID
        // userId: identity.UserId,    // REMOVED: IAM user ID
        // arn: identity.Arn,          // REMOVED: Full ARN
      };
    } catch (error: any) {
      results.sts = {
        status: 'error',
        error: config.server.nodeEnv === 'production' 
          ? 'STS service unavailable' 
          : error.message,
      };
    }

    // Test S3 (list buckets) - only return status, not count
    try {
      const s3 = await getS3();
      const buckets = await s3.send(new ListBucketsCommand({}));
      results.s3 = {
        status: 'ok',
        // bucketCount removed - not needed for health status
      };
    } catch (error: any) {
      results.s3 = {
        status: 'error',
        error: config.server.nodeEnv === 'production' 
          ? 'S3 service unavailable' 
          : error.message,
      };
    }

    // Rekognition - just check if client initializes
    try {
      await getRekognition();
      results.rekognition = { status: 'ok' };
    } catch (error: any) {
      results.rekognition = {
        status: 'error',
        error: config.server.nodeEnv === 'production' 
          ? 'Rekognition service unavailable' 
          : error.message,
      };
    }

    // Textract - just check if client initializes
    try {
      await getTextract();
      results.textract = { status: 'ok' };
    } catch (error: any) {
      results.textract = {
        status: 'error',
        error: config.server.nodeEnv === 'production' 
          ? 'Textract service unavailable' 
          : error.message,
      };
    }

    // Overall status
    const hasError = Object.values(results).some((r: any) => r.status === 'error');
    const overallStatus = hasError ? 'degraded' : 'ok';

    return res.status(hasError ? 503 : 200).json({
      status: overallStatus,
      services: results,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    return res.status(500).json({
      status: 'error',
      error: config.server.nodeEnv === 'production' 
        ? 'Health check failed' 
        : error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// CSRF token endpoint - generates and returns a CSRF token
// This endpoint sets the CSRF cookie and returns the token
// Frontend should call this on app initialization before making any state-changing requests
// Apply csrfProtection directly here to ensure req.csrfToken() is available
app.get('/auth/csrf-token', async (req, res, next) => {
  // Import and apply csrf protection middleware directly
  const { csrfProtection } = await import('./middleware/csrf');
  csrfProtection(req as any, res as any, (err?: any) => {
    if (err) return next(err);
    // The csrfProtection middleware automatically sets the XSRF-TOKEN cookie
    // We also return it in the response body for convenience
    res.json({ csrfToken: (req as any).csrfToken() });
  });
});

// Readiness: verify DB connections and critical dependencies
app.get('/readyz', async (_req, res) => {
  try {
    const { checkDatabaseHealth, checkStorageHealth } = await import('./utils/healthCheck');
    
    const [dbCheck, storageCheck] = await Promise.all([
      checkDatabaseHealth(),
      checkStorageHealth()
    ]);
    
    const ready = dbCheck.status === 'ok' && storageCheck.status === 'ok';
    
    res.status(ready ? 200 : 503).json({ 
      ready,
      checks: {
        database: dbCheck,
        storage: storageCheck
      },
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    res.status(503).json({ 
      ready: false, 
      error: config.server.nodeEnv === 'production' 
        ? 'Readiness check failed' 
        : error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Mount lookups directly to avoid any router composition issues
app.use('/lookups', lookups);

if (config.server.nodeEnv !== 'production') {
  // Debug: list all app-level routes and mounts
  app.get('/__app_routes', (_req, res) => {
    const stack: any[] = (app as any)._router?.stack || [];
    const routes: string[] = [];
    for (const layer of stack) {
      if (layer.route && layer.route.path) {
        const methods = Object.keys(layer.route.methods || {}).map((m) => m.toUpperCase());
        routes.push(`${methods.join(',')} ${layer.route.path}`);
      } else if (layer.name === 'router' && layer.regexp) {
        routes.push(`ROUTER ${layer.regexp}`);
      }
    }
    res.json({ routes });
  });

  // Quick ping under lookups to verify mount
  app.get('/lookups/__ping', (_req, res) => {
    res.json({ ok: true });
  });

  // Swagger UI
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
}

// Maintenance mode check (allows admins to bypass)
// Placed after health checks but before main routes
app.use(checkMaintenanceMode({ allowAdmins: true }));

app.use('/', routes);

// CSRF error handler (must be after routes, before general error handler)
app.use(csrfErrorHandler);

// Final error handler
app.use(errorHandler);

export default app;


