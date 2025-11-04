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
    }
  ]
}