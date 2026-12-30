import { requireAdminAuth } from '@/lib/admin';
import { isOpenRouterTag } from '@/lib/relay/openrouter';

export const runtime = 'nodejs';
export const maxDuration = 15;

// Accept published author/model IDs, including latest aliases and :free-style variants.
const MODEL_ID = /^~?[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?::[a-zA-Z0-9][a-zA-Z0-9_-]*)?$/;

function metric(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function perMillion(value: unknown): number | undefined {
  if (typeof value === 'string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)) value = Number(value);
  const price = metric(value);
  return price === undefined ? undefined : metric(Number((price * 1e6).toPrecision(15)));
}

function normalizeEndpoint(raw: any) {
  if (!isOpenRouterTag(raw?.tag)) return null;
  const name = [raw.provider_name, raw.name].find((s) => typeof s === 'string' && s.trim());
  const uptime = metric(raw.uptime_last_30m);
  return {
    tag: raw.tag,
    name: name?.trim() || raw.tag,
    contextLength: Number.isSafeInteger(raw.context_length) && raw.context_length > 0 ? raw.context_length : undefined,
    input: perMillion(raw.pricing?.prompt),
    output: perMillion(raw.pricing?.completion),
    uptime: uptime !== undefined && uptime <= 100 ? uptime : undefined,
    latency: metric(raw.latency_last_30m?.p50), // Median time to first token, ms; often null for public calls.
  };
}

function failure(code: number, message: string) {
  return Response.json({ error: { message, code } }, { status: code });
}

export async function GET(request: Request) {
  const authErr = await requireAdminAuth(request);
  if (authErr) return authErr;

  const models = new URL(request.url).searchParams.getAll('model');
  const model = models[0];
  if (models.length !== 1 || model.length > 256 || !MODEL_ID.test(model) || model.includes('..')) {
    return failure(400, 'Expected one OpenRouter model ID in author/model format');
  }

  const signal = AbortSignal.timeout(10_000);
  try {
    const res = await fetch(`https://openrouter.ai/api/v1/models/${model}/endpoints`, {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal,
    });
    if (res.status === 404) return failure(404, 'OpenRouter model not found');
    if (!res.ok) return failure(502, 'OpenRouter endpoint lookup failed');

    const payload = await res.json();
    const rows = payload?.data?.endpoints;
    if (!Array.isArray(rows)) return failure(502, 'Invalid OpenRouter endpoint response');
    const endpoints = rows.map(normalizeEndpoint).filter(Boolean);
    return Response.json({ endpoints }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    if (signal.aborted) return failure(504, 'OpenRouter endpoint lookup timed out');
    return failure(502, 'OpenRouter endpoint lookup failed');
  }
}
