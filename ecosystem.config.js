module.exports = {
  apps: [
    {
      name: 'backend-production',
      cwd: '/var/www/backend-production/current',
      script: 'node dist/server.js',
      env: { 
        NODE_ENV: 'production', 
        PORT: process.env.PORT || '4000',
        HOST: '0.0.0.0'
      }
    }
  ]
}