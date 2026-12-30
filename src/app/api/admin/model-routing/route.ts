import { requireAdminAuth } from '@/lib/admin/auth';
import { getModelAliasConfig } from '@/lib/admin/admin-config';
import { getModelRoutes, updateModelRoutes, type ModelRule } from '@/lib/admin/model-routes';
import { getAllProviders, resolveUpstreamModel } from '@/lib/providers/resolver';
import { catalogModels } from '@/lib/providers/catalog';
import { initAllKeyPools, getKeyPoolStats } from '@/lib/relay/key-pool';
import { isOpenRouterTag } from '@/lib/relay/openrouter';
import { supportsEndpoints, measuredLatency, prices } from '@/lib/relay/model-plan';
import { getProviderHealthSnapshot } from '@/lib/health/storage';

export const dynamic = 'force-dynamic';
function error(message: string, status = 400) {
  return Response.json({ error: { message } }, { status });
}
async function configured() {
  const all = await getAllProviders(true);
  await initAllKeyPools(all, true);
  const stats = getKeyPoolStats();
  const providers = Object.values(all).filter(p => p.enabled !== false && stats[p.name]?.total > 0);
  return { providers, stats };
}

export async function GET(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;
  const [{providers, stats}, routes, aliases] = await Promise.all([configured(), getModelRoutes(), getModelAliasConfig(true)]);
  const health = await getProviderHealthSnapshot(providers.map(p => p.name), { historyLimit: 1 });
  const hidden = new Set(aliases.hidden);
  const entries = await Promise.all(providers.map(async p => ({
    id: p.name, name: p.displayName, available: stats[p.name].available > 0,
    openrouter: supportsEndpoints(p), latency: await measuredLatency(p.name),
    status: health.providers.find(h => h.id === p.name)?.status,
  })));
  type Row = typeof entries[number] & {upstreamModel: string; contextLength?: number; maxOutput?: number};
  const groups = new Map<string, Row[]>();
  providers.forEach((p, index) => {
    for (const m of catalogModels(p)) {
      const rows = groups.get(m.id) || [];
      rows.push({ ...entries[index], ...prices(p, m), upstreamModel: resolveUpstreamModel(m.id, p),
        contextLength: m.contextWindow, maxOutput: m.maxOutput });
      groups.set(m.id, rows);
    }
  });
  const models = [...groups].map(([id, providers]) => ({ id, providers, hidden: hidden.has(id), rule: routes.rules[id] }))
    .sort((a,b) => b.providers.length - a.providers.length || a.id.localeCompare(b.id));
  return Response.json({ expand: routes.expand, models }, {headers: {'Cache-Control':'private, no-store'}});
}

export async function PUT(req: Request) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return error('无效请求');
  try {
    if (typeof body.expand === 'boolean' && !body.model) {
      await updateModelRoutes(data => { data.expand = body.expand; return true; });
    } else {
      const {mode, model, provider, endpoint} = body;
      if (typeof model !== 'string' || !model.trim() || !['fixed','preferred','latency','cost','auto'].includes(mode)) return error('无效的模型或策略');
      const rule: ModelRule = {mode};
      if (mode !== 'auto') {
        const {providers} = await configured();
        const candidates = providers.filter(p => catalogModels(p).some(m => m.id === model));
        if (!candidates.length) return error('该模型已无已配置的上游，请刷新');
        if (mode === 'fixed' || mode === 'preferred') {
          const selected = candidates.find(p => p.name === provider);
          if (!selected) return error('所选上游未配置此模型');
          rule.provider = selected.name;
          if (endpoint) {
            if (!supportsEndpoints(selected) || !isOpenRouterTag(endpoint)) return error('无效的 OpenRouter 供应商');
            rule.endpoint = endpoint;
          }
        } else if (endpoint) return error('请先指定 OpenRouter 渠道');
      }
      await updateModelRoutes(data => {
        if (mode === 'auto') delete data.rules[model];
        else data.rules[model] = rule;
        return true;
      });
    }
    return Response.json({success:true});
  } catch { return error('无法保存模型路由，请检查持久化存储。',503); }
}
