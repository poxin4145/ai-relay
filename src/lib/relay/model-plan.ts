import type { ModelRule } from '../admin/model-routes';
import { getModelRoutes } from '../admin/model-routes';
import { getAllProviders, getUpstreamUrl } from '../providers/resolver';
import type { ModelInfo, ProviderConfig } from '../providers/types';
import { catalogModels } from '../providers/catalog';
import { getLatencyStats } from '../smart-routing/latency-tracker';
import { getKeyPoolStats, initAllKeyPools } from './key-pool';
import { isOpenRouter } from './openrouter';
import { RelayError } from '../errors';

export function supportsEndpoints(p: ProviderConfig) {
  return p.headerFormat === 'openai' && isOpenRouter({baseUrl: getUpstreamUrl(p)});
}

// Pricing on a custom relay must come from that relay, not a similarly named public model.
export function prices(p: ProviderConfig, model: ModelInfo) {
  const price = model.pricing;
  if (!price || (p.isCustom && model.pricingSource !== 'upstream')) return {};
  if (![price.input, price.output].every(v => Number.isFinite(v) && v >= 0)) return {};
  const mult = p.priceMultiplier ?? 1;
  return { input: price.input * mult, output: price.output * mult };
}

export async function measuredLatency(id: string) {
  const stats = await getLatencyStats(id);
  return stats.sampleCount && Number.isFinite(stats.avgLatencyMs) ? stats.avgLatencyMs : undefined;
}

export async function modelPlan(model: string, pinned?: ProviderConfig | null, apiType = 'chat') {
  const rule: ModelRule | undefined = (await getModelRoutes()).rules[model];
  if (!rule) return null;
  // An explicit provider::model pin wins. Preserve the endpoint within the selected relay.
  if (pinned) {
    if (pinned.name !== rule.provider || !rule.endpoint) return null;
    if (!supportsEndpoints(pinned)) throw new RelayError('Selected endpoint requires OpenRouter.', 'invalid_request_error', 400);
    return { primary: pinned, fallbacks: [], endpoint: rule.endpoint };
  }
  const all = await getAllProviders();
  const matches = Object.values(all).flatMap(provider => {
    if (provider.enabled === false) return [];
    if (apiType === 'geminiNative' || apiType === 'responses') {
      if (provider.headerFormat === 'anthropic') return [];
    }
    const info = catalogModels(provider).find(m => m.id === model);
    return info ? [{ provider, info }] : [];
  });
  if (rule.mode === 'fixed') {
    const primary = matches.find(m => m.provider.name === rule.provider)?.provider;
    if (!primary || (rule.endpoint && !supportsEndpoints(primary))) {
      throw new RelayError('Selected provider no longer serves this model or protocol. Check model routing.', 'server_error', 503);
    }
    return { primary, fallbacks: [], endpoint: rule.endpoint };
  }
  await initAllKeyPools(Object.fromEntries(matches.map(m => [m.provider.name, m.provider])));
  const stats = getKeyPoolStats();
  const choices = matches.filter(m => stats[m.provider.name]?.available > 0);
  if (!choices.length) throw new RelayError('No available provider for the selected model.', 'server_error', 503);
  const ranked = await Promise.all(choices.map(async ({provider, info}) => {
    let score: number | undefined;
    if (rule.mode === 'preferred') score = provider.name === rule.provider ? 0 : 1;
    if (rule.mode === 'latency') score = await measuredLatency(provider.name);
    if (rule.mode === 'cost') {
      const {input, output} = prices(provider, info);
      if (input != null && output != null) score = input + output;
    }
    return {provider, score: score ?? Infinity};
  }));
  ranked.sort((a,b) => a.score - b.score || (a.provider.tier ?? 2) - (b.provider.tier ?? 2));
  const primary = ranked[0].provider;
  const endpoint = primary.name === rule.provider ? rule.endpoint : undefined;
  if (endpoint && !supportsEndpoints(primary)) throw new RelayError('Selected endpoint requires OpenRouter.', 'invalid_request_error', 400);
  return { primary, fallbacks: ranked.slice(1).map(m => m.provider.name), endpoint };
}
