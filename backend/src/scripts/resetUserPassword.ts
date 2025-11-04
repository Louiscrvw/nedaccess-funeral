import { AppDataSource } from '../config/typeorm.ops';
import bcrypt from 'bcryptjs';

function parseArgs(): { email?: string; username?: string; password: string } {
  const args = process.argv.slice(2);
  const out: any = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--email' && args[i + 1]) out.email = args[++i];
    else if (a === '--username' && args[i + 1]) out.username = args[++i];
    else if (a === '--password' && args[i + 1]) out.password = args[++i];
  }
  if ((!out.email && !out.username) || !out.password) {
    // eslint-disable-next-line no-console
    console.error('Usage: ts-node src/scripts/resetUserPassword.ts (--email <email> | --username <username>) --password <password>');
    process.exit(1);
  }
  return out as { email?: string; username?: string; password: string };
}

async function main() {
  const { email, username, password } = parseArgs();
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const whereSql = email ? 'email=@0' : 'username=@0';
  const value = (email || username || '').toLowerCase();
  const users = await AppDataSource.query(`SELECT TOP 1 id FROM users WHERE ${whereSql}`, [value]);
  if (!users.length) {
    // eslint-disable-next-line no-console
    console.error('User not found');
    process.exit(1);
  }

  const userId = Number(users[0].id);
  const hash = await bcrypt.hash(password, 12);
  await AppDataSource.query('UPDATE users SET password_hash=@0 WHERE id=@1', [hash, userId]);
  // eslint-disable-next-line no-console
  console.log('Password updated for user ID:', userId);

  await AppDataSource.destroy();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('resetUserPassword failed:', err);
  process.exit(1);
});


