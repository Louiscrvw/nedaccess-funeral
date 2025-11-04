import { Request, Response, NextFunction } from 'express';

// Simple in-memory rate limiter
// For production, use Redis-based rate limiting (e.g., express-rate-limit with Redis store)
const requestCounts: Map<string, { count: number; resetTime: number }> = new Map();

// Track burst allowance for authenticated users (more lenient)
const burstAllowance: Map<string, { tokens: number; lastRefill: number }> = new Map();

interface RateLimitOptions {
  windowMs: number; // Time window in milliseconds
  max: number; // Max requests per window
  message?: string;
  keyGenerator?: (req: Request) => string;
  skipAuthenticated?: boolean; // Skip rate limiting for authenticated users
  burstMultiplier?: number; // Allow authenticated users N times the limit in bursts
}

export function rateLimit(options: RateLimitOptions) {
  const {
    windowMs,
    max,
    message = 'Too many requests, please try again later.',
    skipAuthenticated = false,
    burstMultiplier = 3,
    keyGenerator = (req: Request) => {
      // Use API key name or IP address as the key
      const apiKey = (req as any).apiKey?.name;
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      return apiKey || ip;
    }
  } = options;

  return (req: Request, res: Response, next: NextFunction) => {
    const key = keyGenerator(req);
    const now = Date.now();
    
    // Check if user is authenticated (has JWT token or API key)
    const isAuthenticated = !!(req as any).user || !!(req as any).apiKey;
    
    // Skip rate limiting for authenticated users if configured
    if (skipAuthenticated && isAuthenticated) {
      return next();
    }
    
    // Use burst allowance for authenticated users
    if (isAuthenticated && burstMultiplier > 1) {
      const burstKey = `burst_${key}`;
      let burst = burstAllowance.get(burstKey);
      
      if (!burst || now - burst.lastRefill > windowMs) {
        // Refill tokens
        burst = {
          tokens: max * burstMultiplier,
          lastRefill: now
        };
        burstAllowance.set(burstKey, burst);
      }
      
      if (burst.tokens > 0) {
        burst.tokens--;
        return next();
      }
      
      // Burst exhausted, fall through to standard rate limiting
    }
    
    const record = requestCounts.get(key);
    
    if (!record || now > record.resetTime) {
      // New window
      requestCounts.set(key, {
        count: 1,
        resetTime: now + windowMs
      });
      return next();
    }
    
    if (record.count < max) {
      // Within limit
      record.count++;
      return next();
    }
    
    // Rate limit exceeded
    const resetIn = Math.ceil((record.resetTime - now) / 1000);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(record.resetTime / 1000)));
    res.setHeader('Retry-After', String(resetIn));
    
    return res.status(429).json({
      error: 'rate_limit_exceeded',
      message,
      retryAfter: resetIn
    });
  };
}

// Cleanup old entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of requestCounts.entries()) {
    if (now > record.resetTime) {
      requestCounts.delete(key);
    }
  }
  // Cleanup burst allowance older than 5 minutes
  for (const [key, burst] of burstAllowance.entries()) {
    if (now - burst.lastRefill > 300000) {
      burstAllowance.delete(key);
    }
  }
}, 60000); // Cleanup every minute

