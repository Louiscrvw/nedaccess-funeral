module.exports = {
  apps: [
    {
      name: 'backend-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/server.js',
      env: {
        NODE_ENV: 'production',
        PORT: '4000',
        HOST: '0.0.0.0'
      }
    },
    {
      name: 'ocr-worker-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/workers/textractWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production',
        OCR_QUEUE_CONCURRENCY: 5
      }
    },
    {
      name: 'textract-polling-worker-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/workers/textractPollingWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'kyc-worker-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/workers/kycWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'credit-check-worker-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/workers/creditCheckWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};
