import { getModelRoutes } from '@/lib/admin/model-routes';
import { modelsPublic } from '@/lib/admin/access-policy';
// ============================================================
// AI API Relay — GET /v1/models/:model
//
// Returns info about a specific model in OpenAI-compatible format.
// Spec: https://platform.openai.com/docs/api-reference/models/retrieve
// ============================================================

import { NextRequest } from 'next/server';
import { getAllProviders, resolveModelAlias } from '@/lib/providers';
import { getModelAliasConfig } from '@/lib/admin/admin-config';
import { getKeyPool, getKeyPoolStats, validateAuth } from '@/lib/relay';
import { catalogModels } from '@/lib/providers/catalog';
import type { ModelInfo } from '@/lib/providers/types';

export const runtime = 'nodejs';

const RELAY_CREATED = Math.floor(Date.now() / 1000);

/**
 * Find a specific model by ID (or alias-resolved ID) across all providers.
 */
async function findModel(modelId: string): Promise<(ModelInfo & { owned_by: string; configured: boolean }) | null> {
  const pin = /^([^:]+)::(.+)$/.exec(modelId);
  const rawId = pin?.[2] || modelId;
  const [aliasConfig, resolvedId, allProviders, routes] = await Promise.all([
    getModelAliasConfig(),
    resolveModelAlias(rawId),
    getAllProviders(), getModelRoutes(),
  ]);
  const hiddenModels = new Set(aliasConfig.hidden);
  if (hiddenModels.has(rawId) || hiddenModels.has(modelId) || hiddenModels.has(resolvedId)) {
    return null;
  }

  const rule = routes.rules[resolvedId];
  const forced = pin?.[1] || (rule?.mode === 'fixed' ? rule.provider : null);
  const entries = Object.entries(allProviders).filter(([id]) => !forced || id === forced)
    .sort(([idA, a], [idB, b]) => Number(idB === rule?.provider) - Number(idA === rule?.provider) || Number(!!b.isCustom) - Number(!!a.isCustom));
  let fallback = null;
  for (const targetId of rawId === resolvedId ? [rawId] : [rawId, resolvedId]) {
    for (const [providerId, config] of entries) {
      const found = catalogModels(config).find(m => m.id === targetId);
      if (!found) continue;
      await getKeyPool(config);
      const configured = (getKeyPoolStats()[providerId]?.available ?? 0) > 0;
      const result = { ...found, id: modelId, owned_by: providerId, configured };
      if (configured) return result;
      fallback ??= result;
    }
  }
  return fallback;
}

/**
 * GET /v1/models/:model
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ model: string }> }
) {
  const { model: modelParam } = await params;
  const modelId = decodeURIComponent(modelParam);

  // Optional auth — supports Bearer API keys, sk-relay-temp-* keys, and x-api-key
  const authHeader = request.headers.get('authorization') || request.headers.get('x-api-key');
  if (authHeader || request.headers.has('x-goog-api-key') || !(await modelsPublic().catch(() => false))) {
    const isValid = await validateAuth(request);
    if (!isValid) {
      return Response.json(
        { error: { message: 'Invalid relay client key. Use a client key, not a provider key.', type: 'authentication_error', code: 'relay_invalid_key' } },
        { status: 401 }
      );
    }
  }

  const model = await findModel(modelId);
  if (!model) {
    return Response.json(
      {
        error: {
          message: `The model '${modelId}' does not exist.`,
          type: 'invalid_request_error',
          code: 'model_not_found',
        },
      },
      { status: 404 }
    );
  }

  return Response.json({
    id: model.id,
    object: 'model',
    created: RELAY_CREATED,
    owned_by: model.owned_by,
    display_name: model.displayName,
    context_window: model.contextWindow,
    max_output: model.maxOutput || null,
    supports_stream: model.supportsStream ?? true,
    supports_vision: model.supportsVision ?? false,
    supports_tools: model.supportsTools ?? false,
    pricing: model.pricing || null,
    configured: model.configured,
  });
}
