import { NextFunction, Request, Response } from 'express';

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  const { method, originalUrl } = req;
  const userId = (req as any).user?.id || null;
  const apiKeyName = (req as any).apiKey?.name || null;

  // Log immediately when the request is received
  // eslint-disable-next-line no-console
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      phase: 'start',
      method,
      path: originalUrl,
      userId,
      apiKey: apiKeyName,
      ip: req.headers['x-forwarded-for'] || req.ip || undefined,
    })
  );

  function onFinish() {
    res.removeListener('finish', onFinish);
    res.removeListener('close', onFinish);
    res.removeListener('error', onError);
    const end = process.hrtime.bigint();
    const durationMs = Number(end - start) / 1_000_000;
    const status = res.statusCode;
    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        phase: 'end',
        method,
        path: originalUrl,
        status,
        durationMs: Math.round(durationMs * 100) / 100,
        userId,
        apiKey: apiKeyName,
        ip: req.headers['x-forwarded-for'] || req.ip || undefined,
      })
    );
  }

  function onError(err: unknown) {
    res.removeListener('finish', onFinish);
    res.removeListener('close', onFinish);
    res.removeListener('error', onError);
    const end = process.hrtime.bigint();
    const durationMs = Number(end - start) / 1_000_000;
    // eslint-disable-next-line no-console
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        phase: 'error',
        method,
        path: originalUrl,
        durationMs: Math.round(durationMs * 100) / 100,
        userId,
        apiKey: apiKeyName,
        ip: req.headers['x-forwarded-for'] || req.ip || undefined,
        error: String(err),
      })
    );
  }

  res.on('finish', onFinish);
  res.on('close', onFinish);
  res.on('error', onError);
  next();
}


