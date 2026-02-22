module.exports = {
  apps: [
    {
      name: 'frontend-production',
      cwd: '/var/www/frontend-production/current',
      script: 'npx',
      args: 'serve -s dist -l 3000',
      env: { 
        NODE_ENV: 'production', 
        PORT: '3000',
        HOST: '0.0.0.0'
      }
    }
  ]
}