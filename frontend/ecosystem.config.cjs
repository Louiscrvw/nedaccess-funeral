module.exports = {
  apps: [
    {
      name: 'frontend-staging',
      cwd: '/var/www/frontend-staging/current',
      script: 'npx',
      args: 'serve -s -l tcp://0.0.0.0:3000 dist',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        HOST: '0.0.0.0'
      }
    }
  ]
}