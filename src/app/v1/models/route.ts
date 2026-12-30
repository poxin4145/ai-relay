import { getModelRoutes } from '@/lib/admin/model-routes';
import { modelsPublic } from '@/lib/admin/access-policy';
// ============================================================
// AI API Relay — GET /v1/models
//
// Lists all available models in OpenAI-compatible format.
// Spec: https://platform.openai.com/docs/api-reference/models
// ============================================================

import { NextRequest } from 'next/server';
import { getAllProviders } from '@/lib/providers';
import { getModelAliasConfig } from '@/lib/admin/admin-config';
import { getKeyPoolStats, initAllKeyPools, validateAuth } from '@/lib/relay';
import { catalogModels } from '@/lib/providers/catalog';
import type { ModelInfo } from '@/lib/providers/types';

export const runtime = 'nodejs';

/** Timestamp when this relay was started (used as model creation date) */
const RELAY_CREATED = Math.floor(Date.now() / 1000);

/**
 * Build the full models list from provider registry.
 */
async function getAllModels(): Promise<Array<ModelInfo & { owned_by: string; configured: boolean }>> {
  const [allProviders, routes] = await Promise.all([getAllProviders(), getModelRoutes()]);
  await initAllKeyPools(allProviders);
  const poolStats = getKeyPoolStats();

  const models = new Map<string, ModelInfo & { owned_by: string; configured: boolean }>();
  // Prefer custom metadata for duplicate IDs; never advertise a keyless provider.
  const entries = Object.entries(allProviders).sort(([, a], [, b]) =>
    Number(!!b.isCustom) - Number(!!a.isCustom));
  for (const [providerId, config] of entries) {
    if (!poolStats[providerId]?.available) continue;
    for (const model of catalogModels(config)) {
      if (routes.expand) {
        const id = `${providerId}::${model.id}`;
        models.set(id, { ...model, id, displayName: `${model.displayName} · ${config.displayName}`, owned_by: providerId, configured: true });
      }
      const rule = routes.rules[model.id];
      if (rule?.mode === 'fixed' && rule.provider !== providerId) continue;
      if (!models.has(model.id) || rule?.provider === providerId) {
        models.set(model.id, { ...model, owned_by: providerId, configured: true });
      }
    }
  }
  return [...models.values()];
}

/**
 * GET /v1/models
 *
 * Returns all available models in OpenAI-compatible format.
 */
export async function GET(request: NextRequest) {
  // Optional: auth check (some clients expect /v1/models to be public)
  const authHeader = request.headers.get('authorization') || request.headers.get('x-api-key');

  // If auth is provided, validate it; otherwise allow unauthenticated access
  if (authHeader || request.headers.has('x-goog-api-key') || !(await modelsPublic().catch(() => false))) {
    const isValid = await validateAuth(request);
    if (!isValid) {
      return Response.json(
        { error: { message: 'Invalid relay client key. Use a client key, not a provider key.', type: 'authentication_error', code: 'relay_invalid_key' } },
        { status: 401 }
      );
    }
  }

  const [allModels, aliasConfig] = await Promise.all([
    getAllModels(),
    getModelAliasConfig(),
  ]);
  const listed = new Map(allModels.map(m => [m.id, m]));
  for (const [alias, target] of Object.entries(aliasConfig.aliases)) {
    const model = listed.get(target);
    if (model && !listed.has(alias) && !aliasConfig.hidden.includes(target)) {
      allModels.push({...model, id: alias, displayName: alias});
    }
  }
  const hiddenModels = new Set(aliasConfig.hidden);
  const visibleModels = allModels.filter((model) => !hiddenModels.has(model.id) && !hiddenModels.has(model.id.replace(/^[^:]+::/, '')));

  // OpenAI-compatible response format
  return Response.json({
    object: 'list',
    data: visibleModels.map((model) => ({
      id: model.id,
      object: 'model',
      created: RELAY_CREATED,
      owned_by: model.owned_by,
      // Extended fields (non-standard but useful)
      display_name: model.displayName,
      context_window: model.contextWindow,
      max_output: model.maxOutput || null,
      supports_stream: model.supportsStream ?? true,
      supports_vision: model.supportsVision ?? false,
      supports_tools: model.supportsTools ?? false,
      pricing: model.pricing || null,
      configured: model.configured,
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
