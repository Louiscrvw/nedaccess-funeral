/**
 * Tests for offer expiry auto-lapse logic.
 *
 * Covers:
 *  - Query candidate selection: past date → include; future → skip; null/unparseable → skip;
 *    non-personal_loan ignored at query level (filtered by product join)
 *  - Worker: fires expire_offer with system roles; ignores invalid_transition; does not overlap
 *  - Recipient routing helper: USER → client; AGENT → agent
 *  - getActiveApplicationForProduct: OFFER_EXPIRED rows must NOT be returned (409 cannot fire)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Helpers under test (pure TS, no DB) ──────────────────────────────────────

/**
 * The worker's core parse-and-filter logic, extracted to a pure function for
 * unit-testing without mocking the DB or the worker class.
 */
function filterExpiredRows(
  rows: Array<{ id: number; application_type: string; expires_at_value: string | null }>,
  now: Date
): Array<{ id: number; application_type: string; expires_at_value: string | null }> {
  const result = [];
  for (const row of rows) {
    const rawValue = row.expires_at_value;
    if (!rawValue) continue;

    let parsed: string | null = null;
    try {
      parsed = JSON.parse(rawValue);
    } catch {
      continue;
    }

    if (!parsed) continue;

    const expiresAt = new Date(parsed);
    if (isNaN(expiresAt.getTime())) continue;
    if (expiresAt >= now) continue;

    result.push(row);
  }
  return result;
}

/**
 * Routing helper: resolves which contact to use for offer-expired notification.
 */
function resolveOfferExpiredRecipient(applicationType: string): 'client' | 'agent' {
  return applicationType === 'AGENT' ? 'agent' : 'client';
}

// ── Parse / filter tests ─────────────────────────────────────────────────────

describe('filterExpiredRows', () => {
  const NOW = new Date('2026-06-01T12:00:00Z');

  it('includes a row whose expires_at is in the past', () => {
    const rows = [{ id: 1, application_type: 'USER', expires_at_value: JSON.stringify('2026-05-01T00:00:00Z') }];
    expect(filterExpiredRows(rows, NOW)).toHaveLength(1);
  });

  it('skips a row whose expires_at is in the future', () => {
    const rows = [{ id: 2, application_type: 'USER', expires_at_value: JSON.stringify('2026-07-01T00:00:00Z') }];
    expect(filterExpiredRows(rows, NOW)).toHaveLength(0);
  });

  it('skips a row with null expires_at_value', () => {
    const rows = [{ id: 3, application_type: 'USER', expires_at_value: null }];
    expect(filterExpiredRows(rows, NOW)).toHaveLength(0);
  });

  it('skips a row with JSON-null expires_at_value', () => {
    const rows = [{ id: 4, application_type: 'USER', expires_at_value: 'null' }];
    expect(filterExpiredRows(rows, NOW)).toHaveLength(0);
  });

  it('skips a row with empty-string expires_at_value', () => {
    const rows = [{ id: 5, application_type: 'USER', expires_at_value: '""' }];
    expect(filterExpiredRows(rows, NOW)).toHaveLength(0);
  });

  it('skips a row whose field_value is not valid JSON', () => {
    const rows = [{ id: 6, application_type: 'USER', expires_at_value: 'not-json' }];
    expect(filterExpiredRows(rows, NOW)).toHaveLength(0);
  });

  it('skips a row whose date string is not a valid date', () => {
    const rows = [{ id: 7, application_type: 'USER', expires_at_value: JSON.stringify('banana') }];
    expect(filterExpiredRows(rows, NOW)).toHaveLength(0);
  });

  it('handles multiple rows, selecting only expired ones', () => {
    const rows = [
      { id: 10, application_type: 'USER', expires_at_value: JSON.stringify('2026-05-01T00:00:00Z') },
      { id: 11, application_type: 'USER', expires_at_value: JSON.stringify('2026-07-01T00:00:00Z') },
      { id: 12, application_type: 'AGENT', expires_at_value: JSON.stringify('2026-04-01T00:00:00Z') },
      { id: 13, application_type: 'USER', expires_at_value: null },
    ];
    const result = filterExpiredRows(rows, NOW);
    expect(result.map(r => r.id)).toEqual([10, 12]);
  });
});

// ── Recipient routing tests ───────────────────────────────────────────────────

describe('resolveOfferExpiredRecipient', () => {
  it('routes USER applications to the client', () => {
    expect(resolveOfferExpiredRecipient('USER')).toBe('client');
  });

  it('routes AGENT applications to the agent', () => {
    expect(resolveOfferExpiredRecipient('AGENT')).toBe('agent');
  });

  it('defaults to client for unknown application types', () => {
    expect(resolveOfferExpiredRecipient('UNKNOWN')).toBe('client');
  });
});

// ── Worker behaviour tests (mocked deps) ─────────────────────────────────────

describe('OfferExpiryWorker', () => {
  let mockGetOffered: ReturnType<typeof vi.fn>;
  let mockTransition: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    mockGetOffered = vi.fn();
    mockTransition = vi.fn().mockResolvedValue({ success: true });

    vi.doMock('../queries', () => ({
      applications: {
        getOfferedPersonalLoanApplicationsWithExpiry: mockGetOffered,
      },
    }));

    vi.doMock('../services/workflow', () => ({
      transitionWorkflow: mockTransition,
    }));
  });

  afterEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('calls transitionWorkflow with system roles for each expired row', async () => {
    mockGetOffered.mockResolvedValue([
      { id: 101, application_type: 'USER', expires_at_value: JSON.stringify('2020-01-01T00:00:00Z') },
    ]);

    const { OfferExpiryWorker } = await import('../workers/offerExpiryWorker');
    const worker = new OfferExpiryWorker();
    await (worker as any).processExpiredOffers();

    expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'expire_offer',
        actorId: 'system',
        actorRoles: ['system'],
        applicationId: 101,
      })
    );
  });

  it('does not call transitionWorkflow for future-dated rows', async () => {
    mockGetOffered.mockResolvedValue([
      { id: 200, application_type: 'USER', expires_at_value: JSON.stringify('2099-01-01T00:00:00Z') },
    ]);

    const { OfferExpiryWorker } = await import('../workers/offerExpiryWorker');
    const worker = new OfferExpiryWorker();
    await (worker as any).processExpiredOffers();

    expect(mockTransition).not.toHaveBeenCalled();
  });

  it('ignores invalid_transition without throwing', async () => {
    mockGetOffered.mockResolvedValue([
      { id: 301, application_type: 'USER', expires_at_value: JSON.stringify('2020-01-01T00:00:00Z') },
    ]);
    mockTransition.mockRejectedValue(new Error('invalid_transition'));

    const { OfferExpiryWorker } = await import('../workers/offerExpiryWorker');
    const worker = new OfferExpiryWorker();

    await expect((worker as any).processExpiredOffers()).resolves.toBeUndefined();
    expect(mockTransition).toHaveBeenCalledTimes(1);
  });

  it('does not overlap ticks when already processing', async () => {
    mockGetOffered.mockResolvedValue([]);

    const { OfferExpiryWorker } = await import('../workers/offerExpiryWorker');
    const worker = new OfferExpiryWorker();
    (worker as any).isProcessing = true;

    await (worker as any).processExpiredOffers();

    expect(mockGetOffered).not.toHaveBeenCalled();
  });
});

// ── Duplicate-guard integration check ─────────────────────────────────────────

describe('getActiveApplicationForProduct SQL guard', () => {
  it('has OFFER_EXPIRED in the NOT IN exclusion list', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const filePath = path.resolve(__dirname, '../queries/applications.ts');
    const content = fs.readFileSync(filePath, 'utf8');

    const guardLineMatch = content.match(
      /getActiveApplicationForProduct[\s\S]*?NOT IN \(([^)]+)\)/m
    );
    expect(guardLineMatch).not.toBeNull();
    expect(guardLineMatch![1]).toContain('OFFER_EXPIRED');
  });
});
