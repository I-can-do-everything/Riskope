/**
 * Cloudflare Pages does not store Function responses in the CDN from s-maxage, so
 * without this every request would reach Yahoo. The Workers Cache API (free, per data
 * centre) keeps the responses that carry a public s-maxage: canonical 200s, cached 404s
 * and the redirects that fold non-canonical URLs into one key. Responses marked
 * `no-store` (temporary upstream failures) are never put.
 */
export async function withEdgeCache(request: Request, waitUntil: (p: Promise<unknown>) => void, handle: (r: Request) => Promise<Response>): Promise<Response> {
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) return handle(request);
  const key = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await handle(request);
  if (/\bs-maxage=\d+/.test(res.headers.get('cache-control') ?? '')) waitUntil(cache.put(key, res.clone()));
  return res;
}
