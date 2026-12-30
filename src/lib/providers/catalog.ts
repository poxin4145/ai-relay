import { inferModelMetadata } from './model-metadata';
import type { ModelInfo, ProviderConfig } from './types';

/** Only advertise concrete IDs. Wildcard prefixes are routing rules, not models. */
export function catalogModels(provider: Pick<ProviderConfig, 'enabled' | 'models' | 'modelMapping' | 'modelPrefixes'>): ModelInfo[] {
  if (provider.enabled === false) return [];
  const models = new Map<string, ModelInfo>();
  for (const model of provider.models ?? []) {
    if (model.id) models.set(model.id, model);
  }
  const extra = Object.keys(provider.modelMapping ?? {});
  if (!models.size) {
    extra.push(...provider.modelPrefixes.filter(id => !/[-._/:]$/.test(id)));
  }
  for (const id of extra) {
    if (id && !models.has(id)) models.set(id, inferModelMetadata(id));
  }
  return [...models.values()];
}
