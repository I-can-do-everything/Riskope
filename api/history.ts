// Vercel Function: GET /api/history?symbol=SPY
import { handleHistoryRequest } from '../server/yahoo';

export function GET(request: Request): Promise<Response> {
  return handleHistoryRequest(request);
}
