import { DataSource } from 'typeorm';
import path from 'path';
import { env } from './env';

const isTs = __filename.endsWith('.ts');
const rootDir = isTs ? 'src' : 'dist';
const entityGlob = path.join(process.cwd(), `${rootDir}/entities/**/*.${isTs ? 'ts' : 'js'}`);

export const AppDataSource = new DataSource({
  type: 'mssql',
  host: env.OPS_DB_HOST,
  port: env.OPS_DB_PORT || 1433,
  username: env.OPS_DB_USER,
  password: env.OPS_DB_PASS,
  database: env.OPS_DB_NAME,
  
  // Minimal configuration - no migrations, no synchronization
  synchronize: false,
  migrationsRun: false,
  migrations: [],
  migrationsTableName: 'migrations_disabled',
  
  // Only entities
  entities: [entityGlob],
  
  logging: false, // Disable logging to reduce noise
  extra: {
    options: {
      encrypt: true,
      trustServerCertificate: true
    },
    connectionTimeout: 30000,
    requestTimeout: 30000,
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000
    }
  }
});
