// Vercel Function: GET /api/intraday?symbol=SPY&interval=5m
import { handleIntradayRequest } from '../server/intraday.js';

/** FINNHUB_API_KEY is optional; add it under Project Settings, Environment Variables, for real-time US quotes. */
export function GET(request: Request): Promise<Response> {
  return handleIntradayRequest(request, { FINNHUB_API_KEY: process.env.FINNHUB_API_KEY });
}
