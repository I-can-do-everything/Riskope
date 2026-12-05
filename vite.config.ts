import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleHistoryRequest } from './server/yahoo.ts';

/** Serves /api/history locally during `npm run dev`, mirroring the Vercel/Cloudflare functions. */
function devApi(): Plugin {
  return {
    name: 'dev-api',
    configureServer(server) {
      server.middlewares.use('/api/history', async (req, res) => {
        const response = await handleHistoryRequest(new Request(`http://localhost${req.originalUrl}`));
        res.statusCode = response.status;
        response.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(await response.text());
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devApi()],
  build: {
    chunkSizeWarningLimit: 1000,
    // Two pages: the landing page at / and the app at /app/. Directory index files
    // are served as-is by Vercel and Cloudflare Pages, so no rewrites are needed.
    rollupOptions: {
      input: {
        landing: resolve(import.meta.dirname, 'index.html'),
        app: resolve(import.meta.dirname, 'app/index.html'),
      },
    },
  },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'scripts/**/*.test.ts'] },
} as any);
