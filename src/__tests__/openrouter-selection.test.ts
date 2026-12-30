import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requireAdminAuth } from '@/lib/admin';
import { GET } from '@/app/api/admin/openrouter-endpoints/route';
import { applyOpenRouterEndpoint, isOpenRouter } from '@/lib/relay/openrouter';

vi.mock('@/lib/admin', () => ({ requireAdminAuth: vi.fn() }));

const upstream = vi.fn<typeof fetch>();
function lookup(query = 'model=deepseek%2Fdeepseek-v3.2') {
  return GET(new Request(`https://relay.test/api/admin/openrouter-endpoints?${query}`, {
    headers: { Authorization: 'Bearer test-admin' },
  }));
}

describe('OpenRouter endpoint discovery', () => {
  beforeEach(() => {
    vi.mocked(requireAdminAuth).mockResolvedValue(null);
    vi.stubGlobal('fetch', upstream.mockReset());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([401, 503])('returns admin auth error %i before validation', async (status) => {
    const denied = new Response(null, { status });
    vi.mocked(requireAdminAuth).mockResolvedValueOnce(denied);
    expect(await lookup('')).toBe(denied);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(['', 'model=a', 'model=a/b&model=c/d', 'model=../b', 'model=a/%2e%2e',
    'model=a/b%2Fc', 'model=a/%252F', 'model=a/b%3Fx', 'model=a/b%23x', 'model=a/b%0A',
    'model=https://other.test/x', 'model=a/b%5Cc', 'model=a/' + 'b'.repeat(255)])(
    'rejects invalid query %s', async (query) => {
      expect((await lookup(query)).status).toBe(400);
      expect(upstream).not.toHaveBeenCalled();
    },
  );

  it('uses only the public API, preserving full tags, zeroes and missing metrics', async () => {
    upstream.mockResolvedValue(Response.json({ data: { endpoints: [
      { provider_name: 'Example', name: 'Example | model', tag: 'example/fp4/us', context_length: 8192,
        pricing: { prompt: '0.000000259', completion: 0.000002 }, uptime_last_30m: 99.5,
        latency_last_30m: { p50: 150, p99: 500 } },
      { tag: 'example/fp8', name: 'Other', pricing: { prompt: '0', completion: null },
        uptime_last_30m: 0, latency_last_30m: null },
      { tag: 'foo', pricing: { prompt: '', completion: '-1' }, context_length: -1, uptime_last_30m: null },
      null, { name: 'No tag' }, { tag: 'bad tag' },
    ] } }));
    const res = await lookup();
    expect(upstream).toHaveBeenCalledWith('https://openrouter.ai/api/v1/models/deepseek/deepseek-v3.2/endpoints', {
      headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'error', cache: 'no-store',
      signal: expect.any(AbortSignal),
    });
    expect(await res.json()).toEqual({ endpoints: [
      { tag: 'example/fp4/us', name: 'Example', contextLength: 8192, input: 0.259, output: 2, uptime: 99.5, latency: 150 },
      { tag: 'example/fp8', name: 'Other', input: 0, uptime: 0 },
      { tag: 'foo', name: 'foo' },
    ] });
  });

  it('handles model variants, empty lists and upstream failures without leaking details', async () => {
    upstream.mockResolvedValueOnce(Response.json({ data: { endpoints: [] } }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ data: {} }))
      .mockRejectedValueOnce(new Error('private details'));
    expect(await (await lookup('model=a/b:free')).json()).toEqual({ endpoints: [] });
    expect((await lookup()).status).toBe(404);
    expect((await lookup()).status).toBe(502);
    const failure = await lookup();
    expect(failure.status).toBe(502);
    expect(await failure.text()).not.toContain('private details');
  });

  it('reports 504 if timed out while reading JSON', async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    const response = Response.json({});
    vi.spyOn(response, 'json').mockImplementation(async () => {
      controller.abort();
      throw controller.signal.reason;
    });
    upstream.mockResolvedValue(response);
    expect((await lookup()).status).toBe(504);
  });
});

describe('OpenRouter endpoint pinning', () => {
  it('recognizes only the official HTTPS host', () => {
    expect(isOpenRouter({ baseUrl: 'https://OpenRouter.ai/api/v1/' })).toBe(true);
    for (const baseUrl of ['not a URL', 'http://openrouter.ai', 'https://openrouter.ai.attacker.test',
      'https://other.test/openrouter.ai', 'https://openrouter.ai@other.test', 'blob:https://openrouter.ai/a']) {
      expect(isOpenRouter({ baseUrl })).toBe(false);
    }
  });

  it('removes competing routes without mutating inputs or weakening privacy or price limits', () => {
    const provider = Object.freeze({ only: ['old'], allow_fallbacks: true, order: ['other'], ignore: ['example'],
      quantizations: ['fp8'], sort: 'price', zdr: true, max_price: { prompt: 2 } });
    const body = Object.freeze({ provider, model: 'a/b', models: ['other/model'], route: 'fallback', service_tier: 'flex' });
    expect(applyOpenRouterEndpoint(body, 'example/fp4/us/priority')).toEqual({ model: 'a/b', provider: {
      only: ['example/fp4/us/priority'], allow_fallbacks: false, zdr: true, max_price: { prompt: 2 },
    } });
    expect(applyOpenRouterEndpoint({}, 'example')).toEqual({ provider: { only: ['example'], allow_fallbacks: false } });
    expect(() => applyOpenRouterEndpoint({}, 'bad tag')).toThrow();
  });
});
