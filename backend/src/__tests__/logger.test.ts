/**
 * Logger Unit Tests
 * Tests PII redaction and structured logging
 */

import { vi } from 'vitest';
import { logger } from '../utils/logger';

describe('Logger PII Redaction', () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  
  beforeEach(() => {
    consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  
  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });
  
  test('should redact email addresses', () => {
    logger.info('Test message', {
      email: 'user@example.com',
      contactEmail: 'contact@example.com',
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.email).toBe('[REDACTED]');
    expect(logOutput.contactEmail).toBe('[REDACTED]');
  });
  
  test('should redact phone numbers', () => {
    logger.info('Test message', {
      phone: '+264816222724',
      mobile: '0816222724',
      cellPhone: '+1234567890',
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.phone).toBe('[REDACTED]');
    expect(logOutput.mobile).toBe('[REDACTED]');
    expect(logOutput.cellPhone).toBe('[REDACTED]');
  });
  
  test('should redact ID numbers', () => {
    logger.info('Test message', {
      idNumber: '92051600163',
      nationalId: 'ABC123456789',
      passport: 'N1234567',
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.idNumber).toBe('[REDACTED]');
    expect(logOutput.nationalId).toBe('[REDACTED]');
    expect(logOutput.passport).toBe('[REDACTED]');
  });
  
  test('should redact names', () => {
    logger.info('Test message', {
      firstName: 'John',
      lastName: 'Doe',
      fullName: 'John Doe',
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.firstName).toBe('[REDACTED]');
    expect(logOutput.lastName).toBe('[REDACTED]');
    expect(logOutput.fullName).toBe('[REDACTED]');
  });
  
  test('should redact addresses', () => {
    logger.info('Test message', {
      address: '123 Main St',
      street: 'Main Street',
      city: 'Windhoek',
      postalCode: '9000',
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.address).toBe('[REDACTED]');
    expect(logOutput.street).toBe('[REDACTED]');
    expect(logOutput.city).toBe('[REDACTED]');
  });
  
  test('should NOT redact allowed keys', () => {
    logger.info('Test message', {
      count: 5,
      total: 10,
      attempts: 3,
      doc_key: 'id_card_front',
      duration_ms: 150,
      status: 'success',
      requestId: 'abc123',
      userId: '42',
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.count).toBe(5);
    expect(logOutput.total).toBe(10);
    expect(logOutput.attempts).toBe(3);
    expect(logOutput.doc_key).toBe('id_card_front');
    expect(logOutput.duration_ms).toBe(150);
    expect(logOutput.status).toBe('success');
    expect(logOutput.requestId).toBe('abc123');
    expect(logOutput.userId).toBe('42');
  });
  
  test('should redact PII values even with safe keys', () => {
    logger.info('Test message', {
      data: 'user@example.com', // Email-like value
      info: '+264816222724',     // Phone-like value
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.data).toBe('[REDACTED]');
    expect(logOutput.info).toBe('[REDACTED]');
  });
  
  test('should handle nested objects', () => {
    logger.info('Test message', {
      user: {
        email: 'user@example.com',
        count: 5,
      },
      metadata: {
        phone: '+264816222724',
        status: 'active',
      },
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.user.email).toBe('[REDACTED]');
    expect(logOutput.user.count).toBe(5);
    expect(logOutput.metadata.phone).toBe('[REDACTED]');
    expect(logOutput.metadata.status).toBe('active');
  });
  
  test('should handle arrays', () => {
    logger.info('Test message', {
      emails: ['user1@example.com', 'user2@example.com'],
      counts: [1, 2, 3],
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.emails).toEqual(['[REDACTED]', '[REDACTED]']);
    expect(logOutput.counts).toEqual([1, 2, 3]);
  });
  
  test('should truncate very long strings', () => {
    const longString = 'a'.repeat(1000);
    logger.info('Test message', {
      data: longString,
    });
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.data).toContain('[TRUNCATED]');
    expect(logOutput.data.length).toBeLessThan(520); // 500 + [TRUNCATED]
  });
  
  test('should include timestamp and level', () => {
    logger.info('Test message', {});
    
    const logOutput = JSON.parse(consoleLogSpy.mock.calls[0][0]);
    expect(logOutput.ts).toBeDefined();
    expect(logOutput.level).toBe('info');
    expect(logOutput.message).toBe('Test message');
  });
  
  test('security logger should prefix message', () => {
    logger.security('auth.login.failed', { userId: '123' });
    
    const logOutput = JSON.parse(consoleWarnSpy.mock.calls[0][0]);
    expect(logOutput.level).toBe('security');
    expect(logOutput.message).toContain('SECURITY_EVENT');
    expect(logOutput.message).toContain('auth.login.failed');
  });
});
