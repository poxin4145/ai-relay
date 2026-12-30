import { isCloudflareSync } from '../cf-env';
import { getKV } from './admin-config';

export type ModelRule = {mode: 'fixed' | 'preferred' | 'latency' | 'cost'; provider?: string; endpoint?: string};
export type ModelRoutes = {expand: boolean; rules: Record<string, ModelRule>};
const KEY = 'relay:model:routes:v1';

export async function getModelRoutes(): Promise<ModelRoutes> {
  const kv = await getKV();
  const raw = await kv?.get(KEY);
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const rules = Object.assign(Object.create(null), data?.rules || {});
  return { expand: data?.expand === true, rules };
}

// Serialize read-modify-write on single-instance Node deployments (including FileKV).
const state = globalThis as typeof globalThis & { __relayModelWrite?: Promise<void> };
export async function updateModelRoutes(change: (data: ModelRoutes) => boolean) {
  const write = async () => {
    const kv = await getKV();
    if (!kv) throw new Error('Model routing requires persistent storage');
    const data = await getModelRoutes();
    if (!change(data)) return;
    await kv.set(KEY, JSON.stringify(data));
    if (typeof kv.storagePath === 'string') await kv.flush();
  };
  if (isCloudflareSync()) return write();
  const pending = (state.__relayModelWrite || Promise.resolve()).then(write);
  state.__relayModelWrite = pending.catch(() => {});
  return pending;
}

export function removeProviderRoutes(id: string) {
  return updateModelRoutes(data => {
    let changed = false;
    for (const [model, rule] of Object.entries(data.rules)) {
      if (rule.provider !== id) continue;
      delete data.rules[model];
      changed = true;
    }
    return changed;
  });
}
