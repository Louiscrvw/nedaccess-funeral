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
  
  // Clean configuration - no migrations at all
  synchronize: false,
  migrationsRun: false,
  migrations: [], // Empty migrations array
  migrationsTableName: 'migrations_disabled', // Use a different table name to avoid conflicts
  
  // Only entities
  entities: [entityGlob],
  
  logging: true,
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
