'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { adminApiUrl } from '../lib/api-url';

type Props = { apiKey: string; lang: 'zh' | 'en'; onRefreshData: () => Promise<void> };
type T = (zh: string, en: string) => string;
type Metrics = { contextLength?: number; input?: number; output?: number; latency?: number };
type Endpoint = Metrics & { tag: string; name: string; uptime?: number };
type Provider = Metrics & {
  id: string; name: string; available: boolean; openrouter: boolean;
  maxOutput?: number; status?: string; upstreamModel: string;
};
type Rule = { mode: 'fixed' | 'preferred' | 'latency' | 'cost' | 'auto'; provider?: string; endpoint?: string };
type Model = { id: string; hidden: boolean; rule?: Rule; providers: Provider[] };
type Data = { expand: boolean; models: Model[] };
type Change = { expand: boolean } | ({ model: string } & Rule);
type Common = { apiKey: string; t: T };
const path = '/api/admin/model-routing';
const message = (e: unknown) => e instanceof Error ? e.message : String(e);

async function request<R>(key: string, url: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<R> {
  const res = await fetch(adminApiUrl(url), {
    method, signal, cache: 'no-store', body: JSON.stringify(body),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.success === false) {
    throw new Error(json?.error?.message || json?.error || json?.message || `HTTP ${res.status}`);
  }
  return json;
}

function price(p: Metrics) {
  const usd = (n?: number) => n == null ? '—' : `$${n}`;
  return `${usd(p.input)} / ${usd(p.output)}`;
}

function metrics(p: Metrics & { maxOutput?: number; uptime?: number }, t: T) {
  return [
    price(p),
    p.contextLength != null && `${t('上下文', 'Context')} ${p.contextLength.toLocaleString()}`,
    p.maxOutput != null && `${t('最大输出', 'Max output')} ${p.maxOutput.toLocaleString()}`,
    p.latency != null && `${p.latency} ms`,
    p.uptime != null && `${t('可用率', 'Uptime')} ${p.uptime}%`,
  ].filter(Boolean).join(' · ');
}

function EndpointPicker({ apiKey, t, model, value, choose, busy }: Common & {
  model: string; value: string; choose: (tag: string) => void; busy: boolean;
}) {
  const [list, setList] = useState<Endpoint[]>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setError('');
    setList(undefined);
    request<{ endpoints: Endpoint[] }>(apiKey, `/api/admin/openrouter-endpoints?model=${encodeURIComponent(model)}`, 'GET', undefined, ctrl.signal)
      .then(r => { if (!ctrl.signal.aborted) setList(r.endpoints); })
      .catch(e => { if (!ctrl.signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, [apiKey, model, retry]);
  const current = list?.find(e => e.tag === value);
  return <div>
    <label>OpenRouter · {t('内部供应商', 'Endpoint')} · {model}
      <select value={value} disabled={busy} onChange={e => choose(e.target.value)}>
        <option value="">{t('自动选择', 'Automatic')}</option>
        {value && !current && <option value={value}>{value} ({t('已选', 'Selected')})</option>}
        {list?.map(e => <option key={e.tag} value={e.tag}>{e.name} · {e.tag} · {price(e)}</option>)}
      </select>
    </label>
    {current && <small>{metrics(current, t)}</small>}
    {error ? <div role="alert">{error}</div> : !list ? <small>{t('查询中…', 'Loading…')}</small> :
      !list.length ? <small>{t('暂无内部供应商', 'No endpoints found')}</small> :
      value && !current && <small>{t('所选供应商未在当前列表中', 'Selection not in current list')}</small>}
    {(error || list?.length === 0) && <button type="button" onClick={() => setRetry(n => n + 1)}>{t('重试', 'Retry')}</button>}
  </div>;
}

function Channel({ apiKey, t, p, model, endpoint }: Common & { p: Provider; model: string; endpoint?: string }) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [copy, setCopy] = useState('');
  const id = `${p.id}::${model}`;
  async function test() {
    if (!window.confirm(`${p.name} · ${model}${endpoint ? ` · ${endpoint}` : ''}\n${t('将发送真实请求，可能计费。是否继续？', 'This live request may incur charges. Continue?')}`)) return;
    setTesting(true);
    setResult('');
    setError('');
    try {
      const r = await request<{ valid: boolean; latencyMs?: number; status?: string | number; error?: string | { message: string } }>(
        apiKey, `/api/admin/providers/${encodeURIComponent(p.id)}/keys/test`, 'POST', { model, endpoint });
      const detail = [r.status, r.latencyMs != null && `${r.latencyMs} ms`, typeof r.error === 'string' ? r.error : r.error?.message];
      (r.valid ? setResult : setError)([r.valid ? t('测试成功', 'Passed') : t('测试失败', 'Failed'), ...detail].filter(Boolean).join(' · '));
    } catch (e) { setError(message(e)); }
    finally { setTesting(false); }
  }
  return <div className="mr-channel">
    <div className="mr-row">
      <strong>{p.name} · {p.id}</strong>
      <span className={p.available ? 'mr-ok' : 'mr-warn'}>● {p.available ? t('密钥可用', 'Key ready') : t('密钥不可用', 'No ready key')}{p.status && ` · ${p.status}`}</span>
    </div>
    <div>{p.upstreamModel}{endpoint && ` → ${endpoint}`}</div>
    <small>{metrics(p, t)}</small>
    <div className="mr-row">
      <button type="button" title={id} onClick={async () => {
        try { await navigator.clipboard.writeText(id); setCopy(t('已复制', 'Copied')); }
        catch { window.prompt(t('请手动复制', 'Copy manually'), id); }
      }}>{copy || t('复制', 'Copy')} provider::model</button>
      <button type="button" disabled={testing} onClick={test}>{testing ? t('测试中…', 'Testing…') : t('测试', 'Test')}</button>
    </div>
    {result && <div className="mr-ok" role="status">{result}</div>}
    {error && <div role="alert">{error}</div>}
  </div>;
}

function RoutingRow({ apiKey, t, m, busy, save }: Common & {
  m: Model; busy: boolean; save: (change: Change) => Promise<void>;
}) {
  const labels = {
    auto: t('自动', 'Auto'), fixed: t('指定渠道', 'Fixed'), preferred: t('优先渠道', 'Preferred'),
    latency: t('最低延迟', 'Lowest latency'), cost: t('最低价格', 'Lowest price'),
  };
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Rule>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const saved = m.rule ?? { mode: 'auto' };
  const rule = draft || saved;
  const targeted = rule.mode === 'fixed' || rule.mode === 'preferred';
  const channel = targeted ? m.providers.find(p => p.id === rule.provider) : undefined;
  const endpoint = channel?.openrouter ? rule.endpoint || undefined : undefined;
  function edit(next: Rule) {
    setDraft(next);
    setNotice('');
    setError('');
  }
  async function submit(mode: Rule['mode']) {
    setError('');
    setNotice('');
    try {
      await save({ model: m.id, mode, ...(mode !== 'auto' && channel ? { provider: channel.id, endpoint } : {}) });
      setDraft(undefined);
      setNotice(t('已保存', 'Saved'));
    } catch (e) { setError(message(e)); }
  }
  return <div className="mr-model">
    <button type="button" className="mr-row mr-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="mr-grow"><strong>{m.id}</strong>{m.hidden && <span className="mr-warn"> · {t('已隐藏', 'Hidden')}</span>}
        <small>{m.providers.filter(p => p.available).length}/{m.providers.length} {t('渠道可用', 'available')}
          {saved.provider && ` · ${saved.provider}`}{saved.endpoint && ` → ${saved.endpoint}`}</small>
      </span>
      <span className="mr-badge">{labels[saved.mode]}{draft && ' *'}</span>
      <span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
    {open && <div className="mr-body">
      <div className="mr-grid">
        <label>{t('路由策略', 'Routing mode')}
          <select value={rule.mode} disabled={busy} onChange={e => edit({ mode: e.target.value as Rule['mode'] })}>
            {Object.entries(labels).map(([mode, name]) => <option key={mode} value={mode}>{name}</option>)}
          </select>
        </label>
        {targeted && <label>{t('上游渠道', 'Upstream')}
          <select value={rule.provider || ''} disabled={busy} onChange={e => edit({ mode: rule.mode, provider: e.target.value })}>
            <option value="">{t('请选择渠道', 'Choose a channel')}</option>
            {rule.provider && !channel && <option disabled value={rule.provider}>{rule.provider} · {t('已移除', 'Removed')}</option>}
            {m.providers.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}{!p.available && t('（不可用）', ' (unavailable)')}</option>)}
          </select>
        </label>}
      </div>
      <small>{rule.mode === 'fixed' ? t('仅使用指定上游，失败不切换。', 'Only this channel; no failover.') :
        rule.mode === 'preferred' ? t('优先使用所选上游，失败时尝试其他同名渠道。', 'Try other channels with this model on failure.') :
        rule.mode === 'cost' ? t('按输入、输出单价之和排序，缺少价格的渠道排在后面。', 'Rank by input + output price; unknown prices last.') :
        rule.mode === 'latency' ? t('按渠道成功请求的平均响应延迟排序，无样本的排在后面。', 'Average successful channel latency; unknowns last.') :
        t('沿用全局路由策略。', 'Follow global routing.')}</small>
      {channel?.openrouter && <EndpointPicker key={`${channel.id}:${channel.upstreamModel}`} apiKey={apiKey} t={t} busy={busy}
        model={channel.upstreamModel} value={endpoint || ''} choose={tag => edit({ ...rule, endpoint: tag })} />}
      <div className="mr-row">
        <button type="button" className="mr-primary" disabled={busy || (targeted && !channel)} onClick={() => submit(rule.mode)}>{t('保存策略', 'Save route')}</button>
        <button type="button" disabled={busy} onClick={() => submit('auto')}>{t('恢复自动', 'Reset to auto')}</button>
        <span className="mr-ok" role="status">{notice}</span>
      </div>
      {error && <div role="alert">{error}</div>}
      <strong>{t('上游渠道', 'Upstreams')} · {m.providers.length}</strong>
      <small>{t('输入 / 输出：美元每百万 tokens · — 表示未知 · 测试可能计费', 'Input / output: USD per 1M tokens · Tests may incur charges')}</small>
      {!m.providers.length && <small>{t('暂无上游渠道', 'No upstream channels')}</small>}
      <div className="mr-grid">{m.providers.map(p => <Channel key={JSON.stringify([p.id, p.upstreamModel, channel?.id, endpoint])}
        apiKey={apiKey} t={t} p={p} model={m.id} endpoint={channel?.id === p.id ? endpoint : undefined} />)}</div>
    </div>}
  </div>;
}

export default function ModelRoutingCenter(props: Props) {
  return <Center key={props.apiKey} {...props} />;
}

function Center({ apiKey, lang, onRefreshData }: Props) {
  const t: T = (zh, en) => lang === 'zh' ? zh : en;
  const [data, setData] = useState<Data>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [search, setSearch] = useState('');
  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setError('');
    try {
      const result = await request<Data>(apiKey, path, 'GET', undefined, signal);
      if (!signal?.aborted) setData(result);
    } catch (e) { if (!signal?.aborted) setError(message(e)); }
    finally { if (!signal?.aborted) setBusy(false); }
  }, [apiKey]);
  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  async function save(change: Change) {
    setBusy(true);
    setError('');
    try {
      const r = await request<{ success: boolean }>(apiKey, path, 'PUT', change);
      if (!r.success) throw new Error(t('保存失败', 'Save failed'));
      const result = await request<Data>(apiKey, path).catch(e => {
        throw new Error(`${t('已保存，请重新刷新', 'Saved. Please refresh')}: ${message(e)}`);
      });
      setData(result);
    } finally { setBusy(false); }
    onRefreshData().catch(e => setError(message(e)));
  }
  const query = search.trim().toLowerCase();
  const rows = data?.models.filter(m => m.id.toLowerCase().includes(query) ||
    m.providers.some(p => [p.id, p.name, p.upstreamModel].some(s => s.toLowerCase().includes(query)))) || [];
  return <section className="mr-center">
    <style>{styles}</style>
    <div className="mr-row">
      <strong style={{ fontSize: '1.1rem' }}>{t('模型管理中心', 'Model routing')} · {rows.length}/{data?.models.length ?? 0}</strong>
      <button type="button" disabled={busy} onClick={() => load()}>{busy ? t('处理中…', 'Working…') : t('刷新', 'Refresh')}</button>
    </div>
    <label className="mr-row mr-expand">
      <span className="mr-grow">{t('展开 /v1/models', 'Expand /v1/models')}
        <small>{t('额外列出 provider::model。客户端可指定渠道，覆盖模型策略。', 'Also list provider::model IDs')}</small>
      </span>
      <input type="checkbox" role="switch" disabled={!data || busy} checked={data?.expand ?? false}
        onChange={e => save({ expand: e.target.checked }).catch(err => setError(message(err)))} />
    </label>
    <input type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label={t('搜索', 'Search')}
      placeholder={t('搜索模型 ID、上游模型或渠道', 'Search model IDs, upstream models or channels')} />
    {error && <div role="alert">{error}</div>}
    {data && !rows.length && <small>{data.models.length ? t('没有匹配项', 'No matches') : t('暂无模型，请先配置上游渠道', 'No models. Configure an upstream first.')}</small>}
    {rows.map(m => <RoutingRow key={m.id} m={m} t={t} apiKey={apiKey} busy={busy} save={save} />)}
  </section>;
}

const styles = `
.mr-center {--line:#ffffff20; color-scheme:dark; color:#e5e7eb; font-size:14px; line-height:1.55; overflow-wrap:anywhere; margin-bottom:20px}
.mr-center,.mr-center * {box-sizing:border-box; min-width:0}
.mr-center,.mr-center .mr-body,.mr-center .mr-channel,.mr-center .mr-grid {display:grid; gap:12px; grid-template-columns:minmax(0,1fr)}
.mr-center .mr-grid {grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}
.mr-center .mr-row {display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px}
.mr-center .mr-grow {flex:1 1 110px}
.mr-center .mr-channel,.mr-center .mr-expand,.mr-center .mr-model {background:#ffffff06; border:1px solid var(--line); border-radius:14px}
.mr-center .mr-body,.mr-center .mr-channel,.mr-center .mr-expand {padding:12px}
.mr-center .mr-channel {gap:6px; align-content:start}
.mr-center small {display:block; color:#a8b6cb; font-size:12px}
.mr-center .mr-ok {color:#62e7bd}
.mr-center .mr-warn {color:#ffcd86}
.mr-center [role=alert] {color:#ff9caa}
.mr-center .mr-badge {background:#38bdf81a; color:#7dd3fc; padding:3px 9px; border-radius:10px; font-size:12px}
.mr-center button,.mr-center select,.mr-center input {font:inherit; color:inherit; border:1px solid var(--line); border-radius:9px; background:#101724; min-height:44px; padding:8px 12px; max-width:100%; cursor:pointer}
.mr-center select,.mr-center input[type=search] {display:block; width:100%; font-size:16px; margin-top:4px; text-overflow:ellipsis}
.mr-center input[type=search] {cursor:text}
.mr-center input[type=checkbox] {width:42px; height:24px; min-height:0; appearance:none; border-radius:20px; padding:2px; margin:0}
.mr-center input[type=checkbox]::before {content:''; display:block; border-radius:50%; width:18px; height:18px; background:white}
.mr-center input:checked {background:#0284c7}
.mr-center input:checked::before {transform:translateX(18px)}
.mr-center button.mr-primary {background:#7dd3fc; color:#071628; font-weight:600}
.mr-center button.mr-toggle {text-align:left; width:100%; background:transparent; border:none; padding:13px}
.mr-center button:not(:disabled):hover {background:#38bdf82b; color:white}
.mr-center :disabled {opacity:.55; cursor:not-allowed}
.mr-center :focus-visible {outline:2px solid #7dd3fc}
@media(max-width:520px){.mr-center .mr-body,.mr-center .mr-channel {padding:9px}.mr-center button {padding:7px 9px;font-size:13px}}
`;
