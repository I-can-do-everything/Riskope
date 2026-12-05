// Cloudflare Pages Function: GET /api/history?symbol=SPY
import { handleHistoryRequest } from '../../server/yahoo';

interface PagesContext {
  request: Request;
  waitUntil: (p: Promise<unknown>) => void;
}

/**
 * Pages does not store Function responses in the CDN from s-maxage, so without this
 * every request would reach Yahoo. The Workers Cache API (free, per data centre) keeps
 * the responses that carry a public cache-control header: canonical 200s, cached 404s
 * and the redirects that fold non-canonical URLs into one key. 502s are `no-store`
 * and are never put.
 */
export const onRequestGet = async ({ request, waitUntil }: PagesContext): Promise<Response> => {
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) return handleHistoryRequest(request);
  const key = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await handleHistoryRequest(request);
  if (/\bs-maxage=\d+/.test(res.headers.get('cache-control') ?? '')) waitUntil(cache.put(key, res.clone()));
  return res;
};
