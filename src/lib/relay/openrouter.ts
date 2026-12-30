export function isOpenRouter(provider: { baseUrl: string }): boolean {
  try {
    const url = new URL(provider.baseUrl);
    return url.protocol === 'https:' && url.host === 'openrouter.ai' && !url.username && !url.password;
  } catch {
    return false;
  }
}

// OpenRouter slugs: provider[/variant][/region][/tier]. Never derive one from a display name.
export function isOpenRouterTag(tag: unknown): tag is string {
  return typeof tag === 'string' && tag.length <= 256 &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9._-]*){0,3}$/.test(tag);
}

export function applyOpenRouterEndpoint(body: Record<string, any>, tag: string): Record<string, any> {
  if (!isOpenRouterTag(tag)) throw new Error('Invalid OpenRouter endpoint tag');

  const current = body.provider;
  const provider: Record<string, any> = current && typeof current === 'object' && !Array.isArray(current)
    ? { ...current }
    : {};
  // Keep privacy, feature and price constraints; remove competing routing preferences.
  for (const key of ['order', 'ignore', 'sort', 'quantizations', 'preferred_max_latency', 'preferred_min_throughput']) {
    delete provider[key];
  }
  provider.only = [tag];
  provider.allow_fallbacks = false;

  const result: Record<string, any> = { ...body, provider };
  delete result.models;
  delete result.route;
  delete result.service_tier;
  return result;
}
