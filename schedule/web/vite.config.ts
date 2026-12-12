import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The theme and festival name are imported from the shared contracts folder (outside this package).
const contracts = fileURLToPath(new URL('../contracts', import.meta.url))
const web = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    fs: { allow: [web, contracts] },
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
        // Keep Server-Sent Events streaming: no caching or proxy buffering.
        configure: (proxy) => {
          proxy.on('proxyRes', (res) => {
            if (String(res.headers['content-type'] ?? '').includes('text/event-stream')) {
              res.headers['cache-control'] = 'no-cache, no-transform'
              res.headers['x-accel-buffering'] = 'no'
            }
          })
        },
      },
      // Clips and thumbnails (media/clips/…) are served by the API server.
      '/media': { target: 'http://localhost:8787', changeOrigin: true },
      // Teammates' static pages (David's simulation and map), served read only by the API server.
      '^/team(/|$)': { target: 'http://localhost:8787', changeOrigin: true },
      // Marius's Live ops API (ops-dashboard/server.py). Proxied so phones and the LAN use one origin.
      // Not /ops or /map: /map is our own app route, and his /ops page is embedded from port 8000 directly.
      '^/live(/|$)': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      // David's clipper service (crowd-analysis: `python -m highlights serve`): uploads and processing jobs
      // for Creators > Surse video. Large uploads stream through; no timeout.
      '^/clipper(/|$)': { target: 'http://127.0.0.1:8790', changeOrigin: true, timeout: 0, proxyTimeout: 0 },
    },
  },
})
