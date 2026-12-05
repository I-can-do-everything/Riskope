// Cloudflare Pages Function: GET /api/history?symbol=SPY
import { handleHistoryRequest } from '../../server/yahoo.js';
import { withEdgeCache } from '../../server/edgeCache.js';

interface PagesContext {
  request: Request;
  waitUntil: (p: Promise<unknown>) => void;
}

/** Cached per data centre through the Workers Cache API; see server/edgeCache.ts. */
export const onRequestGet = ({ request, waitUntil }: PagesContext): Promise<Response> => withEdgeCache(request, waitUntil, handleHistoryRequest);
