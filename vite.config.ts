import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleHistoryRequest } from './server/yahoo.ts';
import type { IntradayEnv } from './server/intraday.ts';

/** Serves /api/history and /api/intraday locally during `npm run dev`, mirroring the Vercel/Cloudflare functions. */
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
      server.middlewares.use('/api/intraday', async (req, res) => {
        // Loaded through Vite rather than the config loader, which cannot follow its extensionless import.
        const { handleIntradayRequest } = (await server.ssrLoadModule('/server/intraday.ts')) as { handleIntradayRequest: (r: Request, env: IntradayEnv) => Promise<Response> };
        const response = await handleIntradayRequest(new Request(`http://localhost${req.originalUrl}`), { FINNHUB_API_KEY: process.env.FINNHUB_API_KEY });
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
