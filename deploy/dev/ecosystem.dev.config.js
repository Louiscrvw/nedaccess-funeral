// PM2 config for running the NedAccess backend persistently on a shared dev
// machine (survives SSH disconnects/reboots with `pm2 startup` + `pm2 save`).
//
// Usage (from backend/ directory, after `yarn build` or with ts-node-dev directly):
//   pm2 start ../deploy/dev/ecosystem.dev.config.js
//
// This runs the TypeScript dev server (ts-node-dev) so file changes still
// hot-reload, unlike a production PM2 setup that runs the compiled dist/.

module.exports = {
  apps: [
    {
      name: 'nedaccess-backend-dev',
      cwd: __dirname + '/../../backend',
      script: 'yarn',
      args: 'dev',
      env: {
        NODE_ENV: 'development',
      },
    },
  ],
};
