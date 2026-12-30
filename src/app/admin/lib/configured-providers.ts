import type { ProviderInfo } from '../types';
import { catalogModels } from '@/lib/providers/catalog';

// Use total, not available: a failing key must still be diagnosable.
export function isConfiguredUpstream(p: Pick<ProviderInfo, 'enabled' | 'keyCount'>): boolean {
  return p.enabled !== false && p.keyCount > 0;
}

export function configuredModelIds(providers: ProviderInfo[]): string[] {
  const ids = providers.filter(isConfiguredUpstream).flatMap(p => catalogModels(p).map(m => m.id));
  return [...new Set(ids)].sort();
}
