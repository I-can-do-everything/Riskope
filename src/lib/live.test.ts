import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchQuote, LiveError, NO_FUNCTION_MESSAGE, nonJsonError, QUOTE_TIMEOUT_MS, TIMEOUT_MESSAGE } from './live';

const respond = (status: number, body: string, type: string) => new Response(body, { status, headers: { 'content-type': type } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('live quote errors', () => {
  it('treats only an HTML page with 200 or 404 as a missing function', () => {
    expect(nonJsonError(200).retry).toBe(false);
    expect(nonJsonError(404).message).toBe(NO_FUNCTION_MESSAGE);
    // a function timeout on Vercel, a rate limit or an error page on Cloudflare pass
    for (const status of [429, 500, 502, 503, 504]) expect(nonJsonError(status).retry, String(status)).toBe(true);
  });

  it('keeps retrying after a 504 text/plain from the function host', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(504, 'An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT', 'text/plain')));
    const e = (await fetchQuote('BTC-USD').catch((x) => x)) as LiveError;
    expect(e).toBeInstanceOf(LiveError);
    expect(e.retry).toBe(true);
    expect(e.message).not.toBe(NO_FUNCTION_MESSAGE);
  });

  it('says the function is missing when a static host serves its page instead', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => respond(200, '<!doctype html><title>Riskope</title>', 'text/html')));
    const e = (await fetchQuote('SPY').catch((x) => x)) as LiveError;
    expect(e.retry).toBe(false);
    expect(e.message).toBe(NO_FUNCTION_MESSAGE);
  });

  it('gives up on a request that never answers, as a failure worth retrying', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
      ),
    );
    const p = fetchQuote('ETH-USD').catch((x) => x);
    await vi.advanceTimersByTimeAsync(QUOTE_TIMEOUT_MS + 10);
    const e = (await p) as LiveError;
    expect(e.retry).toBe(true);
    expect(e.message).toBe(TIMEOUT_MESSAGE);
  });

  it('stops at once when the caller aborts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
      ),
    );
    const ctrl = new AbortController();
    const p = fetchQuote('SPY', ctrl.signal).catch((x) => x);
    ctrl.abort();
    const e = (await p) as LiveError;
    expect(e.retry).toBe(true);
  });
});
