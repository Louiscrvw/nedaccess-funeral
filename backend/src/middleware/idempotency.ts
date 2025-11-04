import type { Request, Response, NextFunction } from 'express';

// Simple in-memory idempotency store (per-process). For production, use Redis.
const store = new Map<string, { status: number; body: any; expiresAt: number }>();
const TTL_MS = 10 * 60 * 1000; // 10 minutes

export function idempotency(): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const key = (req.headers['idempotency-key'] as string | undefined)?.trim();
    if (!key) return next();

    const now = Date.now();
    const hit = store.get(key);
    if (hit && hit.expiresAt > now) {
      return res.status(hit.status).json(hit.body);
    }

    const originalJson = res.json.bind(res);
    res.json = ((body: any) => {
      try {
        store.set(key, { status: res.statusCode || 200, body, expiresAt: now + TTL_MS });
      } catch {}
      return originalJson(body);
    }) as any;

    next();
  };
}


