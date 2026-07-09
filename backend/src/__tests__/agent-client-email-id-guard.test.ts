/**
 * Tests for the email/idNumber collision guard in POST /agents/clients.
 *
 * The guard was introduced to prevent silent merging of unrelated clients onto
 * the same user_id when two agents submit the same placeholder email with
 * different ID numbers. See: agent-client-management.ts email-match branch.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('../middleware/auth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { id: 99, roles: ['agent'] };
    next();
  },
  requireRole: (..._roles: string[]) => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../services/audit', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));

vi.mock('../queries', async () => {
  const QUsers = {
    checkEmailExistsWithIdNumbers: vi.fn(),
    linkUserToAgent: vi.fn().mockResolvedValue(undefined),
    getUserByIdNumber: vi.fn().mockResolvedValue([]),
    insertUserForAgent: vi.fn(),
    updateUserEmail: vi.fn().mockResolvedValue(undefined),
  };
  const QSystemSettings = {
    getSystemSetting: vi.fn().mockResolvedValue(null),
  };
  const QIdentities = {
    getIdentityDetailsByUserId: vi.fn().mockResolvedValue([]),
  };
  const QEmploymentDetails = { getEmploymentDetailsByUserId: vi.fn().mockResolvedValue(null) };
  const QAddresses = { getAddressesByUserId: vi.fn().mockResolvedValue([]) };
  const QContactDetails = { getContactDetailsByUserId: vi.fn().mockResolvedValue([]) };
  return { users: QUsers, systemSettings: QSystemSettings, identities: QIdentities, employmentDetails: QEmploymentDetails, addresses: QAddresses, contactDetails: QContactDetails };
});

// ── Test app setup ────────────────────────────────────────────────────────────

async function buildApp() {
  const { default: agentClientManagement } = await import('../routes/agent-client-management');
  const app = express();
  app.use(express.json());
  app.use('/', agentClientManagement);
  return app;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    email: 'test@example.com',
    firstName: 'Alice',
    lastName: 'Smith',
    idNumber: 'NA12345678',
    ...overrides,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('POST /agents/clients — email/idNumber collision guard', () => {
  let app: express.Express;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = await buildApp();
  });

  it('200 — email match with matching idNumber links as before', async () => {
    const { users: QUsers } = await import('../queries');
    vi.mocked(QUsers.checkEmailExistsWithIdNumbers).mockResolvedValue([
      { id: 42, email: 'test@example.com', users_id_number: 'NA12345678', identities_id_number: 'NA12345678' },
    ] as any);

    const res = await request(app).post('/agents/clients').send(validBody());

    expect(res.status).toBe(200);
    expect(res.body.userId).toBe(42);
    expect(res.body.created).toBe(false);
    expect(vi.mocked(QUsers.linkUserToAgent)).toHaveBeenCalledWith(42, 99);
  });

  it('409 email_id_mismatch — email match but identities.id_number differs', async () => {
    const { users: QUsers } = await import('../queries');
    vi.mocked(QUsers.checkEmailExistsWithIdNumbers).mockResolvedValue([
      { id: 79, email: 'no@nam.com', users_id_number: 'OTHER999', identities_id_number: 'OTHER999' },
    ] as any);

    const res = await request(app).post('/agents/clients').send(validBody({ email: 'no@nam.com' }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('email_id_mismatch');
    expect(vi.mocked(QUsers.linkUserToAgent)).not.toHaveBeenCalled();
  });

  it('409 email_id_mismatch — no identities row but users.id_number differs', async () => {
    const { users: QUsers } = await import('../queries');
    vi.mocked(QUsers.checkEmailExistsWithIdNumbers).mockResolvedValue([
      { id: 55, email: 'placeholder@test.com', users_id_number: 'ORIGINAL001', identities_id_number: null },
    ] as any);

    const res = await request(app)
      .post('/agents/clients')
      .send(validBody({ email: 'placeholder@test.com', idNumber: 'DIFFERENT002' }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('email_id_mismatch');
    expect(vi.mocked(QUsers.linkUserToAgent)).not.toHaveBeenCalled();
  });

  it('200 — email match with no on-file id_number anywhere links through, audit flags had_id_number_on_file=false', async () => {
    const { users: QUsers } = await import('../queries');
    const { audit } = await import('../services/audit');
    vi.mocked(QUsers.checkEmailExistsWithIdNumbers).mockResolvedValue([
      { id: 79, email: 'no@nam.com', users_id_number: null, identities_id_number: null },
    ] as any);

    const res = await request(app)
      .post('/agents/clients')
      .send(validBody({ email: 'no@nam.com', idNumber: 'FIRST001' }));

    expect(res.status).toBe(200);
    expect(res.body.created).toBe(false);
    expect(vi.mocked(QUsers.linkUserToAgent)).toHaveBeenCalledWith(79, 99);
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({ meta: expect.objectContaining({ had_id_number_on_file: false }) })
    );
  });

  it('200 — identities_id_number takes precedence over users_id_number when both present', async () => {
    const { users: QUsers } = await import('../queries');
    // users.id_number is stale/wrong, identities.id_number is the live truth and matches
    vi.mocked(QUsers.checkEmailExistsWithIdNumbers).mockResolvedValue([
      { id: 33, email: 'multi@test.com', users_id_number: 'STALE000', identities_id_number: 'NA12345678' },
    ] as any);

    const res = await request(app).post('/agents/clients').send(validBody({ email: 'multi@test.com' }));

    expect(res.status).toBe(200);
    expect(vi.mocked(QUsers.linkUserToAgent)).toHaveBeenCalled();
  });

  it('200 — no email match falls through to create-new-user path (unaffected by guard)', async () => {
    const { users: QUsers } = await import('../queries');
    vi.mocked(QUsers.checkEmailExistsWithIdNumbers).mockResolvedValue([]);
    vi.mocked(QUsers.getUserByIdNumber).mockResolvedValue([]);
    vi.mocked(QUsers.insertUserForAgent).mockResolvedValue([{ id: 101 }] as any);

    const res = await request(app).post('/agents/clients').send(validBody());

    expect(res.status).toBe(201);
    expect(res.body.created).toBe(true);
    expect(vi.mocked(QUsers.insertUserForAgent)).toHaveBeenCalled();
  });
});
