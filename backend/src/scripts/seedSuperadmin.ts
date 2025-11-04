import { AppDataSource } from '../config/typeorm.ops';
import bcrypt from 'bcryptjs';

function parseArgs(): { email: string; password: string; username?: string } {
  const args = process.argv.slice(2);
  const out: any = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--email' && args[i + 1]) out.email = args[++i];
    else if (a === '--password' && args[i + 1]) out.password = args[++i];
    else if (a === '--username' && args[i + 1]) out.username = args[++i];
  }
  if (!out.email || !out.password) {
    // eslint-disable-next-line no-console
    console.error('Usage: ts-node src/scripts/seedSuperadmin.ts --email <email> --password <password> [--username <username>]');
    process.exit(1);
  }
  return out as { email: string; password: string; username?: string };
}

async function main() {
  const { email, password, username } = parseArgs();
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const emailLower = email.toLowerCase();
  const existing = await AppDataSource.query('SELECT TOP 1 id, roles FROM users WHERE email=@0', [emailLower]);
  const adminRolesJson = JSON.stringify(['admin']);
  const nowAdmin = async (userId: number) => {
    await AppDataSource.query('UPDATE users SET roles=@0 WHERE id=@1', [adminRolesJson, userId]);
    // eslint-disable-next-line no-console
    console.log('Superadmin ensured. User ID =', userId);
    // eslint-disable-next-line no-console
    console.log('Tip: add this ID to AUTH_ADMIN_USER_IDS in .env for implicit admin allowlist:', userId);
  };

  if (existing.length) {
    const id = Number(existing[0].id);
    await nowAdmin(id);
  } else {
    const hash = await bcrypt.hash(password, 12);
    const ins = await AppDataSource.query(
      'INSERT INTO users (email, username, password_hash, roles) OUTPUT INSERTED.id VALUES (@0, @1, @2, @3)',
      [emailLower, username || null, hash, adminRolesJson]
    );
    const newId = Number(ins[0]?.id);
    await nowAdmin(newId);
  }

  await AppDataSource.destroy();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('seedSuperadmin failed:', err);
  process.exit(1);
});


