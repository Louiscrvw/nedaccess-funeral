/**
 * Tests for the RPA pickup gate on GET /integrations/applications.
 *
 * RPA polls `status=SUBMITTED&income_verification=complete` and must only ever
 * see applications whose latest income verification resolved to CLEAR or
 * CONTINUE_FLAGGED — never a BOUNCE, an ERROR, or a run still in flight.
 *
 * The SQL is asserted against a mocked runQuery so the shape of the filter and
 * the exposed verification fields are covered without a live database.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const runQuery = vi.fn();

vi.mock('../queries/base', () => ({
  runQuery: (...args: unknown[]) => runQuery(...args),
}));

/** Returns [countSql, dataSql, dataParams] from the two runQuery calls. */
async function callList(params: Parameters<typeof listApplicationsForIntegration>[0]) {
  runQuery.mockResolvedValueOnce([{ total: 0 }]).mockResolvedValueOnce([]);
  await listApplicationsForIntegration(params);
  return {
    countSql: runQuery.mock.calls[0]![0] as string,
    dataSql: runQuery.mock.calls[1]![0] as string,
    dataParams: runQuery.mock.calls[1]![1] as unknown[],
  };
}

let listApplicationsForIntegration: typeof import('../queries/applications')['listApplicationsForIntegration'];

beforeEach(async () => {
  runQuery.mockReset();
  ({ listApplicationsForIntegration } = await import('../queries/applications'));
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('listApplicationsForIntegration — income_verification filter', () => {
  it('income_verification=complete restricts to CLEAR and CONTINUE_FLAGGED outcomes', async () => {
    const { countSql, dataSql } = await callList({ offset: 0, limit: 50, incomeVerification: 'complete' });

    for (const sql of [countSql, dataSql]) {
      expect(sql).toContain("iv.outcome IN ('CLEAR', 'CONTINUE_FLAGGED')");
      expect(sql).not.toContain('BOUNCE');
    }
  });

  it('income_verification=complete also requires the verification to be no older than the submission', async () => {
    const { countSql, dataSql } = await callList({ offset: 0, limit: 50, incomeVerification: 'complete' });

    // Without this a resubmitted application would be picked up on the previous
    // submission's verification while the re-triggered OCR is still running.
    for (const sql of [countSql, dataSql]) {
      expect(sql).toContain('a.submitted_at IS NULL OR iv.resolved_at >= a.submitted_at');
    }
    expect(dataSql).toContain('COALESCE(updated_at, created_at) AS resolved_at');
  });

  it('income_verification=pending is the exact inverse, including rows with no verification yet', async () => {
    const { dataSql } = await callList({ offset: 0, limit: 50, incomeVerification: 'pending' });

    expect(dataSql).toContain("iv.outcome IS NULL OR iv.outcome NOT IN ('CLEAR', 'CONTINUE_FLAGGED')");
  });

  it('income_verification=pending also covers a verification that predates the submission', async () => {
    const { dataSql } = await callList({ offset: 0, limit: 50, incomeVerification: 'pending' });

    expect(dataSql).toContain('NOT (a.submitted_at IS NULL OR iv.resolved_at >= a.submitted_at)');
  });

  it('omitting income_verification applies no outcome filter', async () => {
    const { countSql, dataSql } = await callList({ offset: 0, limit: 50 });

    expect(countSql).not.toContain('iv.outcome IN');
    expect(dataSql).not.toContain('iv.outcome IN');
    expect(dataSql).not.toContain('iv.outcome IS NULL');
    expect(dataSql).not.toContain('a.submitted_at IS NULL');
  });

  it('joins only the latest verification per application', async () => {
    const { dataSql } = await callList({ offset: 0, limit: 50, incomeVerification: 'complete' });

    expect(dataSql).toContain('ROW_NUMBER() OVER (PARTITION BY application_id ORDER BY created_at DESC)');
    expect(dataSql).toContain('iv.rn = 1');
  });

  it('exposes verification status, outcome and flags on each item', async () => {
    const { dataSql } = await callList({ offset: 0, limit: 50 });

    expect(dataSql).toContain('iv.status AS income_verification_status');
    expect(dataSql).toContain('iv.outcome AS income_verification_outcome');
    expect(dataSql).toContain('iv.flags AS income_verification_flags');
  });

  it('keeps positional parameters aligned when combined with status and paging', async () => {
    const { dataSql, dataParams } = await callList({
      offset: 100,
      limit: 25,
      status: 'SUBMITTED',
      incomeVerification: 'complete',
    });

    // The outcome filter is inlined (no parameter), so status stays @0 and paging follows it.
    expect(dataSql).toContain('wi.current_state = @0');
    expect(dataSql).toContain('OFFSET @1 ROWS');
    expect(dataSql).toContain('FETCH NEXT @2 ROWS ONLY');
    expect(dataParams).toEqual(['SUBMITTED', 100, 25]);
  });
});
