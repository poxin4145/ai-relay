import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, PUT } from '@/app/api/admin/model-routing/route';
import { GET as list } from '@/app/v1/models/route';
import { GET as detail } from '@/app/v1/models/[model]/route';
import { __adminConfigCacheForTests, saveCustomProvider, deleteCustomProvider, saveModelAliasConfig, setManagedKeys, setModelHidden } from '@/lib/admin/admin-config';
import { clearProvidersCache } from '@/lib/providers';
import { inferModelMetadata } from '@/lib/providers/model-metadata';
import { __resetKeyPoolsForTests } from '@/lib/relay/key-pool';
import { relayRequest } from '@/lib/relay/relay';
import { recordLatency } from '@/lib/smart-routing/latency-tracker';
import { modelPlan } from '@/lib/relay/model-plan';
import { __resetDefaultConfigStore } from '@/lib/config-store';

const model = 'vendor/Chat';
const request = (body?: object) => new NextRequest('http://localhost/api/admin/model-routing', {
  method: body ? 'PUT' : 'GET', headers: {Authorization:'Bearer test-admin'}, body: body && JSON.stringify(body),
});
const set = (mode: string, provider?: string, endpoint?: string) => PUT(request({model,mode,provider,endpoint}));
const send = (id=model) => {
  const body = {model:id, messages:[{role:'user' as const, content:'ping'}]};
  return relayRequest(body,'chat',undefined,JSON.stringify(body));
};
const ok = () => Response.json({choices:[{message:{content:'ok'}}]});
const urls = ['https://alpha.example/v1','https://openrouter.ai/api/v1'];
beforeEach(async () => {
  vi.stubEnv('RELAY_ADMIN_KEY','test-admin');
  vi.stubEnv('RELAY_API_KEY','unit-client');
  (global as any)._mockKVInstance = undefined;
  __adminConfigCacheForTests.resetClients();
  __resetDefaultConfigStore(); __resetKeyPoolsForTests(); clearProvidersCache();
  for (const [i,name] of ['relay_a','relay_b'].entries()) {
    await saveCustomProvider({name, displayName:name, baseUrl:urls[i], modelPrefixes:[model.toLowerCase()],
      headerFormat:'openai',envKeyField:`${name}_KEYS`,isCustom:true,
      models:[inferModelMetadata(model,{pricing:{input:3-i,output:5-i}})]});
    await setManagedKeys(name,[`fake-${name}`]);
  }
});
afterEach(() => {vi.restoreAllMocks();vi.unstubAllEnvs();clearProvidersCache();});

it('groups same-name channels and validates admin, provider and endpoint',async () => {
  expect((await GET(new Request('http://localhost'))).status).toBe(401);
  const j = await (await GET(request())).json();
  expect(j.models).toHaveLength(1);
  expect(j.models[0].providers.map((p:any)=>p.id)).toEqual(['relay_a','relay_b']);
  expect(JSON.stringify(j)).not.toContain('fake-relay');
  expect((await set('fixed','unknown')).status).toBe(400);
  expect((await set('fixed','relay_a','vendor/fp4')).status).toBe(400);
});
it('injects endpoint even for raw chat, preserving namespace and respecting explicit channel override',async () => {
  const mock = vi.spyOn(globalThis,'fetch').mockImplementation(async()=>ok());
  expect((await set('fixed','relay_b','test/fp4')).status).toBe(200);
  await send(); await send(`relay_a::${model}`);
  expect(mock.mock.calls[0][0]).toBe(urls[1]+'/chat/completions');
  expect(JSON.parse(String(mock.mock.calls[0][1]?.body))).toMatchObject({model,provider:{only:['test/fp4'],allow_fallbacks:false}});
  expect(mock.mock.calls[1][0]).toBe(urls[0]+'/chat/completions');
  expect(JSON.parse(String(mock.mock.calls[1][1]?.body)).provider).toBeUndefined();
});
it('uses the selected route through a user alias without changing model case', async () => {
  await saveModelAliasConfig({aliases:{friendly:model},hidden:[]});
  await set('fixed','relay_b');
  const mock = vi.spyOn(globalThis,'fetch').mockImplementation(async()=>ok());
  await send('friendly');
  expect(mock.mock.calls[0][0]).toBe(urls[1]+'/chat/completions');
  expect(JSON.parse(String(mock.mock.calls[0][1]?.body)).model).toBe(model);
});
it('fixed never sends to the second provider on upstream failure', async () => {
  await set('fixed','relay_b');
  const mock=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({}, {status:503}));
  await expect(send()).rejects.toThrow();
  expect(mock.mock.calls.map(([url])=>url)).toEqual([urls[1]+'/chat/completions']);
});
it('preferred fails over only to a matching relay without leaking endpoint parameters',async () => {
  await set('preferred','relay_b','test/fp4');
  const mock=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({}, {status:503})).mockResolvedValueOnce(ok());
  expect((await send()).provider.name).toBe('relay_a');
  expect(JSON.parse(String(mock.mock.calls[1][1]?.body)).provider).toBeUndefined();
});
it('expands pins, supports detail and hides variants with their parent',async () => {
  const client = () => new NextRequest('http://localhost/v1/models', {headers:{Authorization:'Bearer unit-client'}});
  const ids=async()=> (await (await list(client())).json()).data.map((m:any)=>m.id);
  expect(await ids()).toEqual([model]);
  await PUT(request({expand:true}));
  expect((await ids()).sort()).toEqual([model,`relay_b::${model}`,`relay_a::${model}`].sort());
  const get=()=>detail(client(),{params:Promise.resolve({model:`relay_b::${model}`})});
  expect((await (await get()).json()).owned_by).toBe('relay_b');
  await setModelHidden(model,true);
  expect(await ids()).toEqual([]);
  expect((await get()).status).toBe(404);
});
it('ranks using prices and measured latency and clears old selections',async () => {
  await set('cost'); expect((await modelPlan(model))?.primary.name).toBe('relay_b');
  recordLatency('relay_a',1,true); recordLatency('relay_b',1000,true);
  await set('latency'); expect((await modelPlan(model))?.primary.name).toBe('relay_a');
  await set('auto'); expect(await modelPlan(model)).toBeNull();
  await set('fixed','relay_b');await deleteCustomProvider('relay_b');expect(await modelPlan(model)).toBeNull();
});
it('normalizes dollar-per-token prices without treating missing fields as free', () => {
  const actual = inferModelMetadata(model,{pricing:{prompt:'0.00000013',completion:'0.000002'} as any});
  expect(actual.pricing).toEqual({input:0.13,output:2});
  expect(inferModelMetadata(model,actual).pricing).toEqual(actual.pricing);
  expect(inferModelMetadata(model,{pricing:{} as any}).pricing).toBeUndefined();
});
