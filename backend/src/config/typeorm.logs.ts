import { DataSource } from 'typeorm';
import path from 'path';
import { env } from './env';

const isTs = __filename.endsWith('.ts');
const rootDir = isTs ? 'src' : 'dist';
const entityGlob = path.join(process.cwd(), `${rootDir}/entities/logs/**/*.${isTs ? 'ts' : 'js'}`);
const migrationGlob = path.join(process.cwd(), `${rootDir}/migrations/logs/**/*.${isTs ? 'ts' : 'js'}`);

export const LogsDataSource = new DataSource({
  type: 'mssql',
  host: env.LOGS_DB_HOST,
  port: env.LOGS_DB_PORT || 1433,
  username: env.LOGS_DB_USER,
  password: env.LOGS_DB_PASS,
  database: env.LOGS_DB_NAME,
  synchronize: false,
  migrationsRun: false,
  logging: false,
  entities: [entityGlob],
  migrations: [migrationGlob],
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


