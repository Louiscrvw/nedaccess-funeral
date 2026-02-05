/**
 * Logging Metrics Service
 * 
 * Tracks logging health and provides metrics for monitoring
 * Alerts on high error rates and unusual patterns
 */

import { logger } from '../utils/logger';

export class LoggingMetrics {
  private static errorCount = 0;
  private static warningCount = 0;
  private static lastErrorTime: Date | null = null;
  private static lastWarningTime: Date | null = null;
  private static windowStart: Date = new Date();
  private static readonly WINDOW_DURATION_MS = 5 * 60 * 1000; // 5 minutes
  private static readonly ERROR_THRESHOLD = 100;
  private static readonly WARNING_THRESHOLD = 500;
  
  /**
   * Reset counters if window has elapsed
   */
  private static checkWindow(): void {
    const now = new Date();
    const elapsed = now.getTime() - this.windowStart.getTime();
    
    if (elapsed > this.WINDOW_DURATION_MS) {
      // Reset window
      this.errorCount = 0;
      this.warningCount = 0;
      this.windowStart = now;
    }
  }
  
  /**
   * Increment error count and check thresholds
   */
  static incrementErrorCount(): void {
    this.checkWindow();
    this.errorCount++;
    this.lastErrorTime = new Date();
    
    // Alert if error rate too high
    if (this.errorCount === this.ERROR_THRESHOLD) {
      logger.error('High error rate detected', {
        errorCount: this.errorCount,
        timeWindow: '5min',
        alertLevel: 'critical',
        threshold: this.ERROR_THRESHOLD,
      });
    }
  }
  
  /**
   * Increment warning count and check thresholds
   */
  static incrementWarningCount(): void {
    this.checkWindow();
    this.warningCount++;
    this.lastWarningTime = new Date();
    
    // Alert if warning rate too high
    if (this.warningCount === this.WARNING_THRESHOLD) {
      logger.warn('High warning rate detected', {
        warningCount: this.warningCount,
        timeWindow: '5min',
        alertLevel: 'warning',
        threshold: this.WARNING_THRESHOLD,
      });
    }
  }
  
  /**
   * Get current metrics
   */
  static getMetrics() {
    this.checkWindow();
    
    return {
      currentWindow: {
        startedAt: this.windowStart.toISOString(),
        durationMs: this.WINDOW_DURATION_MS,
        errors: this.errorCount,
        warnings: this.warningCount,
      },
      lastEvents: {
        lastError: this.lastErrorTime?.toISOString() || null,
        lastWarning: this.lastWarningTime?.toISOString() || null,
      },
      thresholds: {
        errorThreshold: this.ERROR_THRESHOLD,
        warningThreshold: this.WARNING_THRESHOLD,
      },
      health: {
        isHealthy: this.errorCount < this.ERROR_THRESHOLD && this.warningCount < this.WARNING_THRESHOLD,
        errorRatePercent: (this.errorCount / this.ERROR_THRESHOLD) * 100,
        warningRatePercent: (this.warningCount / this.WARNING_THRESHOLD) * 100,
      },
    };
  }
  
  /**
   * Reset metrics (for testing or manual reset)
   */
  static reset(): void {
    this.errorCount = 0;
    this.warningCount = 0;
    this.lastErrorTime = null;
    this.lastWarningTime = null;
    this.windowStart = new Date();
  }
}

/**
 * Middleware to track logging metrics
 * Call this in error handler middleware
 */
export function trackLoggingMetrics(level: 'error' | 'warn'): void {
  if (level === 'error') {
    LoggingMetrics.incrementErrorCount();
  } else if (level === 'warn') {
    LoggingMetrics.incrementWarningCount();
  }
}
