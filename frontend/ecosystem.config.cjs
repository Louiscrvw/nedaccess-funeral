module.exports = {
  apps: [
    {
      name: 'frontend-staging',
      cwd: '/var/www/frontend-staging/current',
      script: 'npx',
      args: 'serve -s -l tcp://127.0.0.1:3000 dist',
      env: { 
        NODE_ENV: 'production', 
        PORT: '3000',
        HOST: '127.0.0.1'  // Localhost only - nginx will proxy
      }
    }
  ]
}
