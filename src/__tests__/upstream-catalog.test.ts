import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/v1/models/route';
import { POST as addKey } from '@/app/api/admin/providers/[provider]/keys/route';
import { saveCustomProvider } from '@/lib/admin/admin-config';
import { clearProvidersCache } from '@/lib/providers';
import { relayRequest } from '@/lib/relay/relay';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  clearProvidersCache();
});

it('lists and forwards a custom model with a short literal key, excluding placeholders and keyless routes', async () => {
  vi.stubEnv('RELAY_ADMIN_KEY', 'admin-test-key');
  const id = 'private/Chat';
  const provider = {
    name: 'local_test', displayName: 'Local Test', baseUrl: 'https://example.com/v1',
    modelPrefixes: ['private/'], headerFormat: 'openai' as const, envKeyField: 'LOCAL_TEST_KEYS',
    models: [{ id, displayName: id, contextWindow: 4096 }], isCustom: true,
  };
  await saveCustomProvider(provider);
  await saveCustomProvider({ ...provider, name: 'keyless', envKeyField: 'KEYLESS_KEYS', models: [
    { id: 'not-ready', displayName: 'Not Ready', contextWindow: 4096 },
  ] });
  const res = await addKey(new NextRequest('http://localhost/api/admin/providers/local_test/keys', {
    method: 'POST', headers: { Authorization: 'Bearer admin-test-key' },
    body: JSON.stringify({ key: 'YWJj' }),
  }), { params: Promise.resolve({ provider: provider.name }) });
  expect(await res.json()).toMatchObject({ masked: '***' });
  const response = await GET(new NextRequest('http://localhost/v1/models'));
  const ids = (await response.json()).data.map((m: { id: string }) => m.id);
  expect(ids).toContain(id);
  expect(ids).not.toContain('not-ready');
  expect(ids).not.toContain('private/default');
  const upstream = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [{ message: { content: 'ok' } }] }));
  await relayRequest({ model: id, messages: [{ role: 'user', content: 'ping' }] });
  const [url, options] = upstream.mock.calls[0];
  expect(String(url)).toBe('https://example.com/v1/chat/completions');
  expect(new Headers(options?.headers).get('authorization')).toBe('Bearer YWJj');
  expect(JSON.parse(String(options?.body)).model).toBe(id);
});
