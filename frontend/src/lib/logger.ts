/**
 * Centralized logging utility for the NedAccess application
 * Provides different log levels and structured logging
 */

export const LogLevel = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
} as const;

export type LogLevel = typeof LogLevel[keyof typeof LogLevel];

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  category: string;
  message: string;
  data?: any;
  userId?: string;
  sessionId?: string;
  applicationId?: string;
}

class Logger {
  private currentLevel: LogLevel = LogLevel.INFO;
  private logs: LogEntry[] = [];
  private maxLogs = 1000; // Keep last 1000 logs in memory

  constructor() {
    // Set log level from environment or default to INFO
    const envLevel = import.meta.env.VITE_LOG_LEVEL;
    if (envLevel) {
      const parsedLevel = parseInt(envLevel);
      this.currentLevel = (parsedLevel >= 0 && parsedLevel <= 3) ? parsedLevel as LogLevel : LogLevel.INFO;
    }
  }

  private shouldLog(level: LogLevel): boolean {
    return level >= this.currentLevel;
  }

  private formatMessage(level: LogLevel, category: string, message: string): string {
    const timestamp = new Date().toISOString();
    const levelStr = Object.keys(LogLevel).find(key => LogLevel[key as keyof typeof LogLevel] === level) || 'UNKNOWN';
    return `[${timestamp}] ${levelStr} [NEDACCESS:${category}] ${message}`;
  }

  private addLog(entry: LogEntry): void {
    if (!this.shouldLog(entry.level)) return;

    this.logs.push(entry);
    
    // Keep only the last maxLogs entries
    if (this.logs.length > this.maxLogs) {
      this.logs = this.logs.slice(-this.maxLogs);
    }

    // Console output with appropriate method
    const formattedMessage = this.formatMessage(entry.level, entry.category, entry.message);
    
    switch (entry.level) {
      case LogLevel.DEBUG:
        console.debug(formattedMessage, entry.data);
        break;
      case LogLevel.INFO:
        console.info(formattedMessage, entry.data);
        break;
      case LogLevel.WARN:
        console.warn(formattedMessage, entry.data);
        break;
      case LogLevel.ERROR:
        console.error(formattedMessage, entry.data);
        break;
    }
  }

  debug(category: string, message: string, data?: any, context?: Partial<LogEntry>): void {
    this.addLog({
      timestamp: new Date().toISOString(),
      level: LogLevel.DEBUG,
      category,
      message,
      data,
      ...context,
    });
  }

  info(category: string, message: string, data?: any, context?: Partial<LogEntry>): void {
    this.addLog({
      timestamp: new Date().toISOString(),
      level: LogLevel.INFO,
      category,
      message,
      data,
      ...context,
    });
  }

  warn(category: string, message: string, data?: any, context?: Partial<LogEntry>): void {
    this.addLog({
      timestamp: new Date().toISOString(),
      level: LogLevel.WARN,
      category,
      message,
      data,
      ...context,
    });
  }

  error(category: string, message: string, data?: any, context?: Partial<LogEntry>): void {
    this.addLog({
      timestamp: new Date().toISOString(),
      level: LogLevel.ERROR,
      category,
      message,
      data,
      ...context,
    });
  }

  // Convenience methods for common categories
  auth(message: string, data?: any, context?: Partial<LogEntry>): void {
    this.info('AUTH', message, data, context);
  }

  api(message: string, data?: any, context?: Partial<LogEntry>): void {
    this.info('API', message, data, context);
  }

  kyc(message: string, data?: any, context?: Partial<LogEntry>): void {
    this.info('KYC', message, data, context);
  }

  navigation(message: string, data?: any, context?: Partial<LogEntry>): void {
    this.debug('NAV', message, data, context);
  }

  application(message: string, data?: any, context?: Partial<LogEntry>): void {
    this.info('APP', message, data, context);
  }

  agent(message: string, data?: any, context?: Partial<LogEntry>): void {
    this.info('AGENT', message, data, context);
  }

  // Get recent logs for debugging
  getRecentLogs(count: number = 50): LogEntry[] {
    return this.logs.slice(-count);
  }

  // Export logs as JSON for debugging
  exportLogs(): string {
    return JSON.stringify(this.logs, null, 2);
  }

  // Clear logs
  clearLogs(): void {
    this.logs = [];
  }

  // Set log level dynamically
  setLevel(level: LogLevel): void {
    this.currentLevel = level;
    const levelStr = Object.keys(LogLevel).find(key => LogLevel[key as keyof typeof LogLevel] === level) || 'UNKNOWN';
    this.info('LOGGER', `Log level changed to ${levelStr}`);
  }

  // Persist critical errors to localStorage for cross-page debugging
  persistError(category: string, message: string, data?: any): void {
    try {
      const errorKey = 'app_last_error';
      const errorData = {
        timestamp: new Date().toISOString(),
        category,
        message,
        data: JSON.stringify(data),
        url: window.location.href
      };
      localStorage.setItem(errorKey, JSON.stringify(errorData));
      
      // Also keep a history
      const historyKey = 'app_error_history';
      const history = JSON.parse(localStorage.getItem(historyKey) || '[]');
      history.push(errorData);
      // Keep last 10 errors
      if (history.length > 10) history.shift();
      localStorage.setItem(historyKey, JSON.stringify(history));
    } catch (e) {
      console.error('Failed to persist error:', e);
    }
  }

  // Get persisted errors for debugging
  getPersistedErrors(): any[] {
    try {
      const historyKey = 'app_error_history';
      return JSON.parse(localStorage.getItem(historyKey) || '[]');
    } catch {
      return [];
    }
  }

  // Clear persisted errors
  clearPersistedErrors(): void {
    try {
      localStorage.removeItem('app_last_error');
      localStorage.removeItem('app_error_history');
    } catch {}
  }
}

// Create singleton instance
export const logger = new Logger();

// Export for use in components
export default logger;
