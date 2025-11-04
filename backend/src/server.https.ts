/**
 * HTTPS-enabled Server Bootstrap
 * Alternative to server.ts when native HTTPS is needed
 * 
 * Usage:
 * - Development: Generate self-signed certificates
 * - Staging: Use Let's Encrypt certificates
 * - Production: Use reverse proxy (Nginx) instead
 */

import https from 'https';
import http from 'http';
import fs from 'fs';
import app from './app';
import { env } from './config/env';
import { config } from './config/config';
import { AppDataSource } from './config/typeorm.ops.minimal';
import { LogsDataSource } from './config/typeorm.logs';

const port = config.server.port;
const host = process.env.HOST || (config.server.nodeEnv === 'production' ? '0.0.0.0' : '127.0.0.1');

/**
 * Load SSL certificates if HTTPS is enabled
 */
function getSSLOptions(): https.ServerOptions | null {
  if (!config.https.enabled) {
    return null;
  }

  if (!config.https.keyPath || !config.https.certPath) {
    throw new Error('USE_HTTPS is enabled but SSL_KEY_PATH or SSL_CERT_PATH not provided');
  }

  try {
    const options: https.ServerOptions = {
      key: fs.readFileSync(config.https.keyPath),
      cert: fs.readFileSync(config.https.certPath),
    };

    // Add CA certificate if provided (for intermediate certificates)
    if (config.https.caPath) {
      options.ca = fs.readFileSync(config.https.caPath);
    }

    console.log('✅ SSL certificates loaded successfully');
    console.log(`   Key: ${config.https.keyPath}`);
    console.log(`   Cert: ${config.https.certPath}`);
    if (config.https.caPath) {
      console.log(`   CA: ${config.https.caPath}`);
    }

    return options;
  } catch (error) {
    console.error('❌ Failed to load SSL certificates:', error);
    throw error;
  }
}

/**
 * Create HTTP redirect server (optional)
 * Redirects all HTTP traffic to HTTPS
 */
function createHttpRedirectServer(httpsPort: number): http.Server {
  const redirectApp = http.createServer((req, res) => {
    const hostname = req.headers.host?.split(':')[0] || host;
    const redirectUrl = `https://${hostname}:${httpsPort}${req.url}`;
    
    console.log(`🔀 HTTP → HTTPS redirect: ${req.url} → ${redirectUrl}`);
    
    res.writeHead(301, {
      Location: redirectUrl,
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    });
    res.end();
  });

  return redirectApp;
}

async function bootstrap(): Promise<void> {
  try {
    // Initialize databases
    console.log('📦 Initializing databases...');
    await AppDataSource.initialize();
    console.log('✅ verifytoday database connected');

    await LogsDataSource.initialize();
    console.log('✅ verifytoday_logs database connected');

    // Determine protocol and create server
    const sslOptions = getSSLOptions();
    let server: http.Server | https.Server;
    const protocol = sslOptions ? 'https' : 'http';

    if (sslOptions) {
      // Create HTTPS server
      server = https.createServer(sslOptions, app);
      console.log('🔒 Using HTTPS server');

      // Optionally create HTTP → HTTPS redirect server on port 80
      if (config.server.nodeEnv === 'production' && port === 443) {
        const redirectServer = createHttpRedirectServer(port);
        redirectServer.listen(80, host, () => {
          console.log(`🔀 HTTP redirect server listening on http://${host}:80`);
        });
      }
    } else {
      // Create HTTP server
      server = http.createServer(app);
      console.log('⚠️  Using HTTP server (not secure)');
    }

    // Start main server
    server.listen(port, host, () => {
      console.log('');
      console.log('🚀 ═══════════════════════════════════════════════════════');
      console.log(`   Server: ${config.server.apiName || 'VerifyToday API'}`);
      console.log(`   Environment: ${config.server.nodeEnv}`);
      console.log(`   Protocol: ${protocol.toUpperCase()}`);
      console.log(`   Address: ${protocol}://${host}:${port}`);
      console.log('🚀 ═══════════════════════════════════════════════════════');
      console.log('');

      if (config.server.nodeEnv !== 'production') {
        try {
          const baseRoutes = [
            `${protocol}://${host}:${port}/`,
            `${protocol}://${host}:${port}/healthz`,
            `${protocol}://${host}:${port}/auth/csrf-token`,
          ];
          console.log('📍 Dev routes ready:');
          baseRoutes.forEach(route => console.log(`   ${route}`));
          console.log('');
        } catch {
          // ignore
        }
      }

      // Security warnings
      if (config.server.nodeEnv === 'production' && !sslOptions) {
        console.warn('');
        console.warn('⚠️  WARNING: Running in production without HTTPS!');
        console.warn('⚠️  This is NOT SECURE for production use.');
        console.warn('⚠️  Enable USE_HTTPS=true or use a reverse proxy (Nginx).');
        console.warn('');
      }
    });

    // Graceful shutdown
    const shutdown = async (signal: string) => {
      console.log(`\n📴 Received ${signal}, gracefully shutting down...`);
      
      server.close(() => {
        console.log('✅ Server closed');
      });

      try {
        await AppDataSource.destroy();
        console.log('✅ Database connections closed');
      } catch (err) {
        console.error('❌ Error closing database:', err);
      }

      process.exit(0);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Start server
bootstrap();

