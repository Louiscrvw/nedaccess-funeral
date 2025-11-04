import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  // Prefer 127.0.0.1 to avoid IPv6 (::1) resolution issues in some setups
  const rawTarget = env.VITE_API_BASE_URL || 'http://localhost:3000'
  const target = rawTarget.replace('localhost', '127.0.0.1')

  return {
    plugins: [react()],
    build: {
      sourcemap: true,
    },
    server: {
      proxy: {
        '/api': {
          target,
          changeOrigin: true,
          secure: false,
          xfwd: true,
          cookieDomainRewrite: '',
          rewrite: (path) => {
            const newPath = path.replace(/^\/api/, '');
            console.log(`[Vite Proxy] ${path} -> ${target}${newPath}`);
            return newPath;
          },
          configure: (proxy) => {
            proxy.on('error', (err) => {
              console.error('[Vite Proxy Error]', err && (err.stack || err.message || err));
            });
            proxy.on('proxyReq', (proxyReq, req) => {
              try {
                proxyReq.setHeader('X-Forwarded-Proto', 'http');
                proxyReq.setHeader('X-Forwarded-Host', 'localhost:5173');
              } catch {}
              console.log(`[Vite Proxy] Forwarding ${req.method} ${req.url} to ${target}${proxyReq.path}`);
            });
            proxy.on('proxyRes', (proxyRes, req) => {
              console.log(`[Vite Proxy] Response ${proxyRes.statusCode} for ${req.method} ${req.url}`);
            });
          },
        },
      },
    },
  }
})
