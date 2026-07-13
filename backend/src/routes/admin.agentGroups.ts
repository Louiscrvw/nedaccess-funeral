import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import {
  agentGroups as QAgentGroups,
  adminCapabilities as QAdminCapabilities,
  products as QProducts,
} from '../queries';

const router = Router();

// All routes require at least admin/super_admin authentication
router.use(requireAuth, requireRole('admin', 'super_admin'));

// Shorthand for mutation routes that also require the agent_group_management capability
const requireGroupMgmt = requireCapability(ADMIN_CAPABILITIES.AGENT_GROUP_MANAGEMENT);

// ─── Groups ───────────────────────────────────────────────────────────────────

/** GET /admin/groups — list all groups with product/member counts */
router.get('/groups', async (_req, res) => {
  try {
    const groups = await QAgentGroups.listGroups();
    return res.json({ groups });
  } catch (err) {
    console.error('[admin.agentGroups] listGroups failed:', err);
    return res.status(500).json({ error: 'groups_fetch_failed' });
  }
});

const createGroupSchema = z.object({
  name: z.string().min(1).max(160),
  description: z.string().max(1000).nullable().optional(),
});

/** POST /admin/groups — create a new group */
router.post('/groups', requireGroupMgmt, async (req, res) => {
  const parsed = createGroupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });

  const { name, description = null } = parsed.data;
  try {
    const rows = await QAgentGroups.createGroup(name, description ?? null);
    const newId = rows[0]?.id;
    if (!newId) return res.status(500).json({ error: 'group_create_failed' });
    const group = await QAgentGroups.getGroupById(newId);
    return res.status(201).json({ group: group[0] });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('uq_agent_groups_name') || msg.includes('UNIQUE')) {
      return res.status(409).json({ error: 'group_name_taken', message: 'A group with that name already exists.' });
    }
    console.error('[admin.agentGroups] createGroup failed:', err);
    return res.status(500).json({ error: 'group_create_failed' });
  }
});

/** GET /admin/groups/:id — group detail + products + member count */
router.get('/groups/:id', async (req, res) => {
  const groupId = String(req.params.id);
  try {
    const [group, products, memberCount] = await Promise.all([
      QAgentGroups.getGroupById(groupId),
      QAgentGroups.getGroupProducts(groupId),
      QAgentGroups.countGroupMembers(groupId),
    ]);
    if (!group.length) return res.status(404).json({ error: 'group_not_found' });
    return res.json({ group: { ...group[0], products, memberCount } });
  } catch (err) {
    console.error('[admin.agentGroups] getGroup failed:', err);
    return res.status(500).json({ error: 'group_fetch_failed' });
  }
});

const updateGroupSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(1000).nullable().optional(),
  isActive: z.boolean().optional(),
});

/** PATCH /admin/groups/:id — update name/description/isActive */
router.patch('/groups/:id', requireGroupMgmt, async (req, res) => {
  const groupId = String(req.params.id);
  const parsed = updateGroupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });

  try {
    const existing = await QAgentGroups.getGroupById(groupId);
    if (!existing.length) return res.status(404).json({ error: 'group_not_found' });

    const updateFields: { name?: string; description?: string | null; isActive?: boolean } = {};
    if (parsed.data.name !== undefined) updateFields.name = parsed.data.name;
    if (parsed.data.description !== undefined) updateFields.description = parsed.data.description;
    if (parsed.data.isActive !== undefined) updateFields.isActive = parsed.data.isActive;
    await QAgentGroups.updateGroup(groupId, updateFields);
    const updated = await QAgentGroups.getGroupById(groupId);
    return res.json({ group: updated[0] });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('uq_agent_groups_name') || msg.includes('UNIQUE')) {
      return res.status(409).json({ error: 'group_name_taken', message: 'A group with that name already exists.' });
    }
    console.error('[admin.agentGroups] updateGroup failed:', err);
    return res.status(500).json({ error: 'group_update_failed' });
  }
});

// ─── Group products ───────────────────────────────────────────────────────────

const setProductsSchema = z.object({
  productIds: z.array(z.coerce.number().int().positive()),
});

/** PUT /admin/groups/:id/products — replace full product set */
router.put('/groups/:id/products', requireGroupMgmt, async (req, res) => {
  const groupId = String(req.params.id);
  const parsed = setProductsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });

  try {
    const existing = await QAgentGroups.getGroupById(groupId);
    if (!existing.length) return res.status(404).json({ error: 'group_not_found' });

    await QAgentGroups.setGroupProducts(groupId, parsed.data.productIds);
    const products = await QAgentGroups.getGroupProducts(groupId);
    return res.json({ products });
  } catch (err) {
    console.error('[admin.agentGroups] setProducts failed:', err);
    return res.status(500).json({ error: 'products_update_failed' });
  }
});

// ─── Group members ────────────────────────────────────────────────────────────

const membersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().max(200).optional(),
});

/** GET /admin/groups/:id/members — paginated agent list, optional ?search= filter */
router.get('/groups/:id/members', async (req, res) => {
  const groupId = String(req.params.id);
  const qs = membersQuerySchema.safeParse(req.query);
  const page = qs.success ? qs.data.page : 1;
  const size = qs.success ? qs.data.size : 25;
  const search = qs.success ? qs.data.search : undefined;
  const offset = (page - 1) * size;

  try {
    const existing = await QAgentGroups.getGroupById(groupId);
    if (!existing.length) return res.status(404).json({ error: 'group_not_found' });

    const [members, total] = await Promise.all([
      QAgentGroups.getGroupMembers(groupId, offset, size, search),
      QAgentGroups.countGroupMembers(groupId, search),
    ]);

    return res.json({ members, total, page, size });
  } catch (err) {
    console.error('[admin.agentGroups] getMembers failed:', err);
    return res.status(500).json({ error: 'members_fetch_failed' });
  }
});

const agentSearchQuerySchema = z.object({
  q: z.string().min(3).max(200),
});

/** GET /admin/agents/search?q= — search all users by email for the add-member picker */
router.get('/agents/search', async (req, res) => {
  const qs = agentSearchQuerySchema.safeParse(req.query);
  if (!qs.success) return res.status(400).json({ error: 'invalid_query', details: qs.error.format() });

  try {
    const users = await QAgentGroups.searchAgentUsers(qs.data.q);
    return res.json({ users });
  } catch (err) {
    console.error('[admin.agentGroups] agentSearch failed:', err);
    return res.status(500).json({ error: 'agent_search_failed' });
  }
});

// ─── User group assignment ────────────────────────────────────────────────────

const assignGroupSchema = z.object({
  groupId: z.union([z.coerce.number().int().positive(), z.null()]),
});

/** PATCH /admin/users/:userId/group — assign or remove agent group */
router.patch('/users/:userId/group', requireGroupMgmt, async (req, res) => {
  const userId = String(req.params.userId);
  const parsed = assignGroupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });

  const { groupId } = parsed.data;

  try {
    // Verify group exists if one is being assigned
    if (groupId !== null) {
      const group = await QAgentGroups.getGroupById(String(groupId));
      if (!group.length) return res.status(404).json({ error: 'group_not_found' });
    }

    await QAgentGroups.setUserGroup(userId, groupId);
    return res.json({ success: true, userId, groupId });
  } catch (err) {
    console.error('[admin.agentGroups] assignGroup failed:', err);
    return res.status(500).json({ error: 'group_assignment_failed' });
  }
});

// ─── Admin capabilities management ───────────────────────────────────────────

const setCapabilitiesSchema = z.object({
  capabilities: z.array(z.string()),
});

/** GET /admin/users/:userId/capabilities — get admin capabilities for a user */
router.get('/users/:userId/capabilities', async (req, res) => {
  const userId = String(req.params.userId);
  try {
    const capabilities = await QAdminCapabilities.getCapabilityDetails(userId);
    return res.json({ capabilities });
  } catch (err) {
    console.error('[admin.agentGroups] getCapabilities failed:', err);
    return res.status(500).json({ error: 'capabilities_fetch_failed' });
  }
});

/** PUT /admin/users/:userId/capabilities — replace full capability set */
router.put('/users/:userId/capabilities', requireGroupMgmt, async (req, res) => {
  const userId = String(req.params.userId);
  const parsed = setCapabilitiesSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });

  const grantedBy = req.user!.id;

  try {
    const { ALL_CAPABILITIES, CAPABILITY_ALLOWED_ROLES } = await import('../constants/capabilities');
    const { users: QUsers } = await import('../queries');
    const { audit } = await import('../services/audit');

    // Resolve target user's roles to validate capability-role compatibility
    const targetUserRows = await QUsers.getUserById(userId);
    const targetRoles: string[] = targetUserRows.length > 0
      ? JSON.parse(targetUserRows[0].roles || '[]')
      : [];

    const validSlugs = ALL_CAPABILITIES;
    const filtered = parsed.data.capabilities.filter(
      (c): c is typeof validSlugs[number] => {
        if (!(validSlugs as readonly string[]).includes(c)) return false;
        const allowedRoles = CAPABILITY_ALLOWED_ROLES[c as keyof typeof CAPABILITY_ALLOWED_ROLES] ?? ['admin'];
        // Accept if the target user holds at least one of the allowed roles
        return allowedRoles.some((r) => targetRoles.includes(r));
      },
    );

    // Diff old vs new for audit log
    const oldCaps = await QAdminCapabilities.getCapabilitiesForUser(userId);
    const added = filtered.filter((c) => !oldCaps.includes(c));
    const removed = oldCaps.filter((c) => !(filtered as string[]).includes(c));

    await QAdminCapabilities.setCapabilities(userId, filtered, grantedBy);
    const updated = await QAdminCapabilities.getCapabilityDetails(userId);

    // Audit grant/revoke changes
    if (added.length > 0 || removed.length > 0) {
      await audit({
        actorId: String(grantedBy),
        action: 'user.capabilities.updated',
        resourceType: 'user',
        resourceId: userId,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { targetUserId: userId, added, removed, targetRoles },
      });
    }

    return res.json({ capabilities: updated });
  } catch (err) {
    console.error('[admin.agentGroups] setCapabilities failed:', err);
    return res.status(500).json({ error: 'capabilities_update_failed' });
  }
});

// Also expose products list for the UI (needed when editing group products)
/** GET /admin/groups/products/all — list all products (for group product picker) */
router.get('/groups/products/all', async (_req, res) => {
  try {
    const products = await QProducts.listProducts({ active: true });
    return res.json({ products });
  } catch (err) {
    console.error('[admin.agentGroups] listAllProducts failed:', err);
    return res.status(500).json({ error: 'products_fetch_failed' });
  }
});

export default router;
