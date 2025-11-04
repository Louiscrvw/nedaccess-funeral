module.exports = {
  apps: [
    {
      name: 'frontend-staging-watcher',
      script: 'echo "Frontend served by nginx - no PM2 process needed"',
      watch: ['/var/www/frontend-staging/current'],
      watch_delay: 1000,
      ignore_watch: ['node_modules'],
      env: {
        NODE_ENV: 'production'
      },
      // This is just a placeholder - nginx serves the files
      // You can remove this entirely if you don't need PM2 monitoring
      instances: 1,
      autorestart: false, // Don't restart, just monitor
      max_restarts: 0
    }
  ]
}
