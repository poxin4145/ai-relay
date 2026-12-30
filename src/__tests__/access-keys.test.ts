import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, PUT } from '@/app/api/admin/access-keys/route';
import { GET as models } from '@/app/v1/models/route';
import { GET as detail } from '@/app/v1/models/[model]/route';
import { POST as chat } from '@/app/v1/chat/completions/route';
import { __resetBootstrapAuthCacheForTests, initializeBootstrapApiKey } from '@/lib/admin/bootstrap-auth';
import { __resetRuntimeSettingsCacheForTests } from '@/lib/admin/runtime-settings';
import { generateTempKey, validateAuth } from '@/lib/relay/auth';

const req = (key: string, body?: object) => new NextRequest('http://localhost/api/admin/access-keys', {
  headers: key ? { Authorization: `Bearer ${key}` } : {}, method: body ? 'PUT' : 'GET', body: body && JSON.stringify(body),
});
const put = (body: object, admin = 'admin') => PUT(req(admin, body));
const valid = (key: string) => validateAuth(req(key));
const reset = () => {
  delete (global as any)._mockKVInstance;
  __resetBootstrapAuthCacheForTests();
  __resetRuntimeSettingsCacheForTests();
};
beforeEach(() => { reset(); vi.stubEnv('RELAY_ADMIN_KEY', 'admin'); vi.stubEnv('RELAY_API_KEY', 'default'); });
afterEach(() => { reset(); vi.unstubAllEnvs(); });

describe('access keys', () => {
  it.each(['x', 'a'.repeat(300)])('accepts custom bootstrap key of length %#', async key => {
    vi.stubEnv('RELAY_ADMIN_KEY', ''); vi.stubEnv('RELAY_API_KEY', '');
    await initializeBootstrapApiKey(key);
    expect((await GET(req(key))).status).toBe(200);
    expect(await valid(key)).toBe(true);
  });
  it('retires temporary tokens signed with the old admin fallback', async () => {
    vi.stubEnv('RELAY_SIGNING_SECRET', '');
    const old = await generateTempKey(120);
    expect(await valid(old.key)).toBe(true);
    await put({ action: 'admin', currentKey: 'admin', nextKey: 'x' });
    expect(await valid(old.key)).toBe(false);
    expect(await valid((await generateTempKey(120)).key)).toBe(true);
  });
  it('requires current admin key, rotates and isolates roles across cache resets', async () => {
    expect((await put({ action: 'admin', currentKey: 'wrong', nextKey: 'x' })).status).toBe(403);
    expect((await put({ action: 'admin', currentKey: 'admin', nextKey: 'x' })).status).toBe(200);
    __resetBootstrapAuthCacheForTests();
    expect((await GET(req('admin'))).status).toBe(401);
    expect((await GET(req('x'))).status).toBe(200);
    expect(await valid('x')).toBe(false);
    expect(await valid('default')).toBe(true);
    const long = 'a'.repeat(256);
    expect((await put({ action: 'admin', currentKey: 'x', nextKey: long }, 'x')).status).toBe(200);
    expect((await GET(req(long))).status).toBe(200);
    expect((await GET(req('x'))).status).toBe(401);
  });
  it('supports client create, disable, edit while disabled, enable and delete', async () => {
    const key = 'q', nextKey = 'y'.repeat(256);
    expect((await put({ action: 'add', key })).status).toBe(200);
    expect(await valid(key)).toBe(true);
    expect((await GET(req(key))).status).toBe(401);
    await put({ action: 'toggle', key });
    expect(await valid(key)).toBe(false);
    await put({ action: 'edit', key, nextKey });
    expect(await valid(nextKey)).toBe(false);
    await put({ action: 'toggle', key: nextKey });
    expect(await valid(nextKey)).toBe(true);
    await put({ action: 'delete', key: nextKey });
    expect(await valid(nextKey)).toBe(false);
    expect(await valid(key)).toBe(false);
  });
  it('retires default client without affecting admin and rejects empty or conflicting credentials', async () => {
    for (const key of ['', 'a b', 'a,b', 'admin', 'default']) expect((await put({action:'add', key})).status).toBe(400);
    await put({ action: 'replaceBase', nextKey: 'z' });
    expect(await valid('default')).toBe(false);
    expect(await valid('z')).toBe(true);
    expect((await GET(req('admin'))).status).toBe(200);
  });
  it('protects model list and detail and identifies gateway auth failures', async () => {
    expect((await models(req(''))).status).toBe(200);
    await put({ action: 'visibility', publicModels: false });
    expect((await models(req(''))).status).toBe(401);
    expect((await detail(req(''), { params: Promise.resolve({ model: 'test' }) })).status).toBe(401);
    expect((await models(req('default'))).status).toBe(200);
    const r = await chat(new NextRequest('http://localhost/v1/chat/completions', {method:'POST'}));
    expect((await r.json()).error.code).toBe('relay_invalid_key');
  });
});
