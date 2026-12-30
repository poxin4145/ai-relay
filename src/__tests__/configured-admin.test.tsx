import './with-legacy-providers';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import ModelKeyTest from '@/app/admin/components/ModelKeyTest';
import ModelAliasesTab from '@/app/admin/components/ModelAliasesTab';
import { configuredModelIds } from '@/app/admin/lib/configured-providers';
import { POST } from '@/app/api/admin/routing/route';
import { getRoutingConfig, saveRoutingConfig, DEFAULT_ROUTING_CONFIG } from '@/lib/smart-routing';
import { getKV, getFallbackChain, getPriorityRules, savePriorityRules, setFallbackChain } from '@/lib/admin/admin-config';

const unused = { id: 'unused', name: 'UnusedPreset', keyCount: 0, availableKeys: 0, configured: false, modelPrefixes: ['prefix-'], models: [{ id: 'phantom', displayName: 'Phantom', contextWindow: 1 }] };
const actual = { ...unused, id: 'solo', name: 'OnlyConfigured', configured: true, keyCount: 1, models: [{ id: 'real-chat', displayName: 'Chat', contextWindow: 2048 }] };
const disabled = { ...unused, id: 'off', name: 'DisabledProvider', enabled: false, keyCount: 1 };
const html = (providers: typeof unused[]) => renderToStaticMarkup(<ModelKeyTest providers={providers} lang="zh" apiKey="" t={{}} />);
afterEach(() => vi.unstubAllEnvs());

it('offers no test selectors when no configured provider exists', () => {
  const result = html([unused, disabled]);
  expect(result).toContain('暂无已配置的上游');
  expect(result).not.toContain('<select');
});

it('only offers configured providers, including those with failing keys', () => {
  const result = html([unused, disabled, actual]);
  expect(result).toContain('OnlyConfigured');
  expect(result).not.toContain('UnusedPreset');
  expect(result).not.toContain('DisabledProvider');
});

it('lists actual models without aliases, omits keyless presets and deduplicates', () => {
  const providers = [unused, disabled, actual, actual];
  expect(configuredModelIds(providers)).toEqual(['real-chat']);
  const result = renderToStaticMarkup(<ModelAliasesTab providers={providers} apiKey="" onRefreshData={async () => {}} />);
  expect(result).toContain('real-chat');
  expect(result).not.toContain('phantom');
});

it('requires admin authorization and explicit confirmation to restore only routing defaults', async () => {
  vi.stubEnv('RELAY_ADMIN_KEY', 'unit-admin');
  const kv = await getKV();
  const reset = (key: string, confirm: boolean) => POST(new NextRequest('http://localhost/api/admin/routing', {
    method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ action: 'reset_defaults', confirm }),
  }));
  await saveRoutingConfig({ enabled: true, strategy: 'cost', maxRetries: 9, providerTimeoutMs: { openai: 3000 } });
  await savePriorityRules([{ id: 'r1', name: 'Primary', enabled: true, modelPattern: 'gpt-*', providerOrder: ['openai'] }]);
  await setFallbackChain('openai', []);
  await kv.set('admin:keys:openai', ['test']);
  expect(await getFallbackChain('openai', ['static'])).toEqual([]);
  expect((await reset('wrong', true)).status).toBe(401);
  expect((await reset('unit-admin', false)).status).toBe(400);
  expect(await getPriorityRules()).toHaveLength(1);
  expect((await reset('unit-admin', true)).status).toBe(200);
  expect(await getRoutingConfig()).toEqual(DEFAULT_ROUTING_CONFIG);
  expect(await getPriorityRules()).toEqual([]);
  expect(await getFallbackChain('openai', ['static'])).toEqual(['static']);
  expect(await kv.get('relay:route:config')).toBeNull();
  expect(await kv.get('admin:keys:openai')).toEqual(['test']);
});
