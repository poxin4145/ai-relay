import { requireAdminAuth } from '@/lib/admin/auth';
import { generateSecureRelayApiKey, getBootstrappedApiKey, getEnvRelayApiKeys, getEffectiveRelayAdminKeys } from '@/lib/admin/bootstrap-auth';
import { getRuntimeSettings, saveRuntimeSettings } from '@/lib/admin/runtime-settings';
import { signingOverride, adminOverride, modelsPublic, validKey } from '@/lib/admin/access-policy';
import { constantTimeEqual } from '@/lib/relay/auth';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
function fail(message: string, status = 400) {
  return Response.json({ error: { message } }, { status, headers });
}

async function manage(req: Request, write: boolean) {
  const denied = await requireAdminAuth(req);
  if (denied) return denied;
  try {
    const [settings, admin, visible, bootstrap] = await Promise.all([
      getRuntimeSettings(true, true), adminOverride(), modelsPublic(), getBootstrappedApiKey(),
    ]);
    const base = bootstrap ? [bootstrap] : getEnvRelayApiKeys();
    const active = new Set(settings.extraClientKeys || []);
    const disabled = new Set(settings.disabledClientKeys || []);
    let replaced = !!settings.replaceBaseClients;
    let adminOverridden = !!admin;
    let publicModels = visible;
    if (write) {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return fail('Invalid JSON');
      const { action, key, nextKey, currentKey } = body;
      if (action === 'admin') {
        const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
        if (typeof currentKey !== 'string' || !constantTimeEqual(token, currentKey)) return fail('当前管理员密钥不正确', 403);
        if (!validKey(nextKey) || nextKey === currentKey) return fail('请填写不同的新密钥，不含空格、逗号或临时令牌前缀');
        if (active.has(nextKey) || disabled.has(nextKey) || base.includes(nextKey)) return fail('管理员密钥不能与客户端密钥相同');
        if (!process.env.RELAY_SIGNING_SECRET?.trim()) await signingOverride(generateSecureRelayApiKey());
        await adminOverride(nextKey);
        adminOverridden = true;
      } else if (action === 'visibility') {
        if (typeof body.publicModels !== 'boolean') return fail('Invalid visibility');
        publicModels = await modelsPublic(body.publicModels);
      } else {
        const keys = [...active, ...disabled];
        if (action === 'add' || action === 'edit' || action === 'replaceBase') {
          const candidate = action === 'add' ? key : nextKey;
          if (!validKey(candidate)) return fail('请使用非空 ASCII 密钥，不含空格、逗号或临时令牌前缀');
          if (keys.includes(candidate) || base.includes(candidate) || (await getEffectiveRelayAdminKeys()).includes(candidate)) return fail('密钥重复或与管理员密钥冲突');
          if (action === 'edit') {
            const list = active.has(key) ? active : disabled;
            if (!list.delete(key)) return fail('密钥不存在', 404);
            list.add(candidate);
          } else {
            if (action === 'replaceBase') {
              if (replaced || !base.length) return fail('默认客户端密钥已替换或不存在');
              if (!process.env.RELAY_SIGNING_SECRET?.trim()) await signingOverride(generateSecureRelayApiKey());
              replaced = true;
              for (const k of base) { active.delete(k); disabled.delete(k); }
            }
            active.add(candidate);
          }
        } else if (action === 'toggle' || action === 'delete') {
          if (!keys.includes(key)) return fail('密钥不存在', 404);
          const enabled = active.delete(key);
          disabled.delete(key);
          if (action === 'toggle') (enabled ? disabled : active).add(key);
        } else return fail('Unknown action');
        if (active.size + disabled.size > 50) return fail('最多管理 50 个客户端密钥');
        await saveRuntimeSettings({ extraClientKeys: [...active], disabledClientKeys: [...disabled], replaceBaseClients: replaced });
      }
    }
    return Response.json({
      clients: [...active, ...disabled].map(key => ({ key, enabled: active.has(key) })),
      publicModels, adminOverridden, environmentClient: !replaced && base.length > 0,
    }, { headers });
  } catch {
    return fail('无法读写持久化存储，请检查数据库或挂载目录。', 503);
  }
}
export const GET = (req: Request) => manage(req, false);
export const PUT = (req: Request) => manage(req, true);
