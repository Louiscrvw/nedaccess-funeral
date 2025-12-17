module.exports = {
  apps: [
    {
      name: 'backend-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/server.js',
      env: { 
        NODE_ENV: 'production', 
        PORT: process.env.PORT || '4001',
        HOST: '0.0.0.0'
      }
    },
    {
      name: 'ocr-worker-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/workers/textractWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production',
        OCR_QUEUE_CONCURRENCY: 5
      }
    },
    {
      name: 'textract-worker-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/workers/textractWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'textract-polling-worker-staging',
      cwd: '/var/www/backend-staging/current',
      script: 'node dist/workers/textractPollingWorker.js',
      instances: 1,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
}