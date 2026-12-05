// Cloudflare Pages Function: GET /api/intraday?symbol=SPY&interval=5m
import { handleIntradayRequest, type IntradayEnv } from '../../server/intraday.js';
import { withEdgeCache } from '../../server/edgeCache.js';

interface PagesContext {
  request: Request;
  env: IntradayEnv;
  waitUntil: (p: Promise<unknown>) => void;
}

/**
 * FINNHUB_API_KEY is optional: set it as an encrypted variable in the Pages project
 * settings to get real-time US quotes. Without it the function uses Yahoo alone.
 */
export const onRequestGet = ({ request, env, waitUntil }: PagesContext): Promise<Response> =>
  withEdgeCache(request, waitUntil, (r) => handleIntradayRequest(r, { FINNHUB_API_KEY: env?.FINNHUB_API_KEY }));
