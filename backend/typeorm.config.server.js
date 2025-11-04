const { DataSource } = require('typeorm');
const path = require('path');

// Load environment variables
require('dotenv').config();

const entityGlob = path.join(process.cwd(), 'dist/entities/**/*.js');
const migrationGlob = path.join(process.cwd(), 'dist/migrations/ops/**/*.js');

module.exports = new DataSource({
  type: 'mssql',
  host: process.env.OPS_DB_HOST,
  port: parseInt(process.env.OPS_DB_PORT) || 1433,
  username: process.env.OPS_DB_USER,
  password: process.env.OPS_DB_PASS,
  database: process.env.OPS_DB_NAME,
  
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

