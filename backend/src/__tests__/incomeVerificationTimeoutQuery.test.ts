/**
 * Tests for the income-verification timeout worker's candidate query.
 *
 * The worker bounces personal loans stuck in SUBMITTED whose verification never
 * completed. The query has to be narrow enough not to bounce healthy applications
 * and broad enough to catch a stalled *re*-verification, where a row from the
 * previous submission still exists.
 *
 * Asserted against a mocked runQuery so the SQL shape is covered without a database.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const runQuery = vi.fn();

vi.mock('../queries/base', () => ({
  runQuery: (...args: unknown[]) => runQuery(...args),
}));

let getSubmittedPersonalLoanApplicationsAwaitingVerification:
  typeof import('../queries/applications')['getSubmittedPersonalLoanApplicationsAwaitingVerification'];

let sql: string;
let sqlParams: unknown[];

beforeEach(async () => {
  runQuery.mockReset().mockResolvedValue([]);
  ({ getSubmittedPersonalLoanApplicationsAwaitingVerification } = await import('../queries/applications'));
  await getSubmittedPersonalLoanApplicationsAwaitingVerification(25);
  sql = runQuery.mock.calls[0]![0] as string;
  sqlParams = runQuery.mock.calls[0]![1] as unknown[];
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('getSubmittedPersonalLoanApplicationsAwaitingVerification', () => {
  it('restricts to personal loan and overdraft applications in SUBMITTED', () => {
    expect(sql).toContain("p.key_slug IN ('personal_loan', 'overdraft')");
    expect(sql).toContain("wi.current_state = 'SUBMITTED'");
  });

  it('measures the cutoff from submitted_at using the passed hours', () => {
    expect(sql).toContain('a.submitted_at < DATEADD(hour, -@0, GETUTCDATE())');
    expect(sqlParams).toEqual([25]);
  });

  it('ignores applications that were never submitted', () => {
    expect(sql).toContain('a.submitted_at IS NOT NULL');
  });

  it('excludes applications whose verification resolved past PENDING', () => {
    expect(sql).toContain('NOT EXISTS');
    expect(sql).toContain("iv.status <> 'PENDING'");
  });

  it('only counts a verification that is no older than the current submission', () => {
    // A resubmit refreshes submitted_at, so a row from the previous submission must
    // not mask a stalled re-verification.
    expect(sql).toContain('COALESCE(iv.updated_at, iv.created_at) >= a.submitted_at');
  });
});
