// Cloudflare Pages Function: GET /api/history?symbol=SPY
import { handleHistoryRequest } from '../../server/yahoo';

export const onRequestGet = ({ request }: { request: Request }) => handleHistoryRequest(request);
