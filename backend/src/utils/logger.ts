/**
 * Simple logger utility for structured logging
 */

interface LogContext {
  [key: string]: any;
}

function formatLog(level: string, message: string, context?: LogContext): string {
  return JSON.stringify({
    ts: new Date().toISOString(),
    level,
    message,
    ...context
  });
}

export const logger = {
  info(message: string, context?: LogContext): void {
    console.log(formatLog('info', message, context));
  },

  warn(message: string, context?: LogContext): void {
    console.warn(formatLog('warn', message, context));
  },

  error(message: string, context?: LogContext): void {
    console.error(formatLog('error', message, context));
  },

  debug(message: string, context?: LogContext): void {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(formatLog('debug', message, context));
    }
  }
};

