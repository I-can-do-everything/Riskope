// Vercel Function: GET /api/history?symbol=SPY
import { handleHistoryRequest } from '../server/yahoo.js';

export function GET(request: Request): Promise<Response> {
  return handleHistoryRequest(request);
}
