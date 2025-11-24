# Query Functions Directory

This directory contains all SQL query functions for the application. All database queries MUST be centralized here.

## Structure

```
src/queries/
├── index.ts              # Exports all query modules
├── base.ts               # Core utilities (runQuery, withTransaction)
├── users.ts              # User-related queries
├── applications.ts       # Application-related queries
├── products.ts           # Product-related queries
├── agentApplications.ts  # Agent application queries
├── forms.ts              # Form definition queries
├── documents.ts          # Document-related queries
├── userProfiles.ts       # User profile queries
├── applicationSections.ts # Application section queries
├── workflow.ts           # Workflow-related queries
└── agentKyc.ts          # Agent KYC queries
```

## Usage

### Import Query Functions

```typescript
import { users as QUsers, applications as QApplications } from '../queries';

// Use query functions
const user = await QUsers.getUserById(userId);
const apps = await QApplications.listApplicationsByUserId(userId);
```

### Available Query Modules

- `base` - Core query utilities
- `users` - User management queries
- `applications` - Application queries
- `products` - Product queries
- `agentApplications` - Agent application queries
- `forms` - Form definition queries
- `documents` - Document queries
- `userProfiles` - User profile queries
- `applicationSections` - Application section queries
- `workflow` - Workflow queries
- `agentKyc` - Agent KYC queries

## Adding New Query Functions

### 1. Choose the Right File

Add queries to the appropriate file based on domain:
- User-related → `users.ts`
- Application-related → `applications.ts`
- Product-related → `products.ts`
- etc.

### 2. Follow the Pattern

```typescript
import { runQuery, SqlParams } from './base';

/**
 * Get user by email address
 * @param email - User email address
 * @returns User row or empty array
 */
export async function getUserByEmail(email: string): Promise<UserRow[]> {
  return runQuery<UserRow[]>(
    'SELECT TOP 1 * FROM users WHERE email = @0',
    [email]
  );
}
```

### 3. Export from index.ts

```typescript
// In src/queries/index.ts
export * as users from './users';
```

### 4. Use in Route Files

```typescript
// In src/routes/auth.ts
import { users as QUsers } from '../queries';

router.get('/user/:email', async (req, res) => {
  const users = await QUsers.getUserByEmail(req.params.email);
  if (users.length === 0) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  res.json(users[0]);
});
```

## Rules

### ✅ DO

- Use `runQuery<T>()` from `base.ts` for all queries
- Provide explicit parameter types
- Provide explicit return types
- Use `SqlParams` type for parameters
- Handle null/undefined parameters properly
- Support transactions via optional `QueryRunner` parameter

### ❌ DON'T

- Use `AppDataSource.query()` directly (use `runQuery()` instead)
- Use `any` types for parameters or return values
- Put SQL queries in route files
- Access arrays without length checks
- Assign `undefined` to optional properties

## Transaction Support

Query functions can support transactions by accepting an optional `QueryRunner` parameter:

```typescript
export async function updateUser(
  userId: number,
  email: string,
  runner?: QueryRunner
): Promise<void> {
  await runQuery<void>(
    'UPDATE users SET email = @0 WHERE id = @1',
    [email, userId],
    runner
  );
}
```

Use with transactions:

```typescript
import { withTransaction } from './base';

await withTransaction(async (qr) => {
  await QUsers.updateUser(userId, email, qr);
  await QUsers.logUserChange(userId, 'EMAIL_UPDATED', qr);
});
```

## Type Safety

All query functions must follow TypeScript strict mode rules:

- No `any` types
- Explicit parameter types
- Explicit return types
- Handle `undefined` properly (exactOptionalPropertyTypes: true)
- Check array lengths before access
- Convert `req.params.*` to proper types

See `.cursor/rules/04-type-safety-checklist.mdc` for detailed guidelines.

## Examples

### Single Row Query

```typescript
export async function getUserById(userId: number): Promise<UserRow | null> {
  const rows = await runQuery<UserRow[]>(
    'SELECT TOP 1 * FROM users WHERE id = @0',
    [userId]
  );
  return rows.length > 0 ? rows[0] : null;
}
```

### Insert with Return ID

```typescript
export async function createUser(params: {
  email: string;
  username: string;
  passwordHash: string;
}): Promise<number> {
  const result = await runQuery<{ id: number }[]>(
    `INSERT INTO users (email, username, password_hash)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2)`,
    [params.email, params.username, params.passwordHash]
  );
  return result[0]?.id ?? 0;
}
```

### Update Query

```typescript
export async function updateUserEmail(
  userId: number,
  email: string
): Promise<void> {
  await runQuery<void>(
    'UPDATE users SET email = @0 WHERE id = @1',
    [email, userId]
  );
}
```

### Query with Optional Parameters

```typescript
export async function searchUsers(
  email?: string | null,
  status?: string | null
): Promise<UserRow[]> {
  const sql = `
    SELECT * FROM users
    WHERE (@0 IS NULL OR email = @0)
      AND (@1 IS NULL OR status = @1)
  `;
  const params: SqlParams = [email ?? null, status ?? null];
  return runQuery<UserRow[]>(sql, params);
}
```

## Testing

Query functions can be unit tested independently:

```typescript
import { QUsers } from '../queries';

describe('QUsers', () => {
  it('should get user by id', async () => {
    const user = await QUsers.getUserById(1);
    expect(user).toBeDefined();
  });
});
```

## Migration Guide

If you find inline SQL queries in route files:

1. **Extract the query** to appropriate file in `src/queries/`
2. **Create a query function** following the pattern above
3. **Export** from `src/queries/index.ts`
4. **Replace** inline query with function call
5. **Test** the change

Example:

```typescript
// Before (in route file)
const users = await AppDataSource.query(
  'SELECT * FROM users WHERE email = @0',
  [email]
);

// After (in route file)
import { users as QUsers } from '../queries';
const users = await QUsers.getUserByEmail(email);
```

