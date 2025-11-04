import { DataSource } from 'typeorm';
import path from 'path';
import { env } from './src/config/env';

const isTs = __filename.endsWith('.ts');
const rootDir = isTs ? 'src' : 'dist';
const entityGlob = path.join(process.cwd(), `${rootDir}/entities/**/*.${isTs ? 'ts' : 'js'}`);
const migrationGlob = path.join(process.cwd(), `${rootDir}/migrations/ops/**/*.${isTs ? 'ts' : 'js'}`);

export default new DataSource({
  type: 'mssql',
  host: env.OPS_DB_HOST,
  port: env.OPS_DB_PORT || 1433,
  username: env.OPS_DB_USER,
  password: env.OPS_DB_PASS,
  database: env.OPS_DB_NAME,
  
  // Entity-driven configuration
  synchronize: false,
  migrationsRun: false,
  
  // Paths
  entities: [entityGlob],
  migrations: [migrationGlob],
  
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
