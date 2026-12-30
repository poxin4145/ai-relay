'use client';
import React, { useEffect, useState } from 'react';
import { adminApiUrl } from '../lib/api-url';

type State = { clients: { key: string; enabled: boolean }[]; publicModels: boolean; adminOverridden: boolean; environmentClient: boolean };
type Props = { apiKey: string; lang: 'zh' | 'en'; onAdminChanged: (key: string) => void };
function generate() {
  return 'sk-relay-' + Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
}
export default function AccessKeysTab({ apiKey, lang, onAdminChanged }: Props) {
  const t = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const [data, setData] = useState<State>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState('');
  const [edit, setEdit] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [client, setClient] = useState('');
  const [model, setModel] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [result, setResult] = useState('');
  const path = adminApiUrl('/api/admin/access-keys');
  const base = typeof window === 'undefined' ? '/v1' : window.location.origin + '/v1';
  useEffect(() => {
    const c = new AbortController();
    fetch(path, { headers: { Authorization: `Bearer ${apiKey}` }, signal: c.signal, cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw Error(j.error?.message); setData(j); })
      .catch(e => { if (!c.signal.aborted) setNote(e.message); });
    return () => c.abort();
  }, [apiKey, path]);
  function select(key: string) { setClient(key); setModels([]); setModel(''); setResult(''); }
  async function save(action: string, values: Record<string, unknown>) {
    if (busy) return;
    setBusy(true); setNote('');
    try {
      const r = await fetch(path, { method: 'PUT', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...values }) });
      const j = await r.json();
      if (!r.ok) throw Error(j.error?.message || String(r.status));
      setData(j);
      if (action === 'admin') {
        setCurrent(''); setNext(''); setRepeat(''); onAdminChanged(next);
      } else if (action !== 'visibility') {
        setDraft(''); setEdit('');
        if (action === 'add' || action === 'replaceBase') select(draft);
        else if (client === values.key) select('');
      }
      setNote(t('设置已保存', 'Saved'));
    } catch (e) { setNote(String(e)); } finally { setBusy(false); }
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setNote(t('已复制，请勿公开分享', 'Copied. Keep private.')); }
    catch { setNote(t('复制失败，请检查剪贴板权限', 'Clipboard unavailable')); }
  }
  async function test(chat: boolean) {
    setBusy(true); setResult('…');
    try {
      const r = await fetch(chat ? '/v1/chat/completions' : '/v1/models', {
        method: chat ? 'POST' : 'GET', redirect: 'error', cache: 'no-store',
        headers: { Authorization: `Bearer ${client}`, 'Content-Type': 'application/json' },
        body: chat ? JSON.stringify({ model: model.trim(), messages: [{ role: 'user', content: 'ping' }], max_tokens: 8, stream: false }) : undefined,
      });
      const j = await r.json();
      if (!r.ok) {
        const msg = j.error?.code === 'upstream_auth_error' ? t('客户端已通过，上游凭据或模型权限被拒绝', 'Upstream auth rejected') :
          r.status === 401 ? t('网关拒绝客户端密钥，请勿填写上游 Key', 'Invalid relay client key') : j.error?.message;
        throw Error(`${r.status} · ${msg || r.statusText}`);
      }
      if (chat) {
        if (!j.choices?.length) throw Error(t('响应缺少 choices', 'Missing choices'));
        setResult('200 · ' + t('聊天转发成功', 'Chat succeeded') + ' ' + String(j.choices[0]?.message?.content || '').slice(0, 200));
      } else {
        const ids: string[] = j.data.map((m: { id: string }) => m.id);
        setModels(ids); setModel(ids[0] || ''); setResult(`200 · ${ids.length} ${t('个可用模型', 'models')}`);
      }
    } catch (e) { setResult(String(e)); } finally { setBusy(false); }
  }
  const field = (label: string, value: string, update: (s: string) => void) =>
    <input aria-label={label} placeholder={label} type="password" autoComplete="new-password" value={value} onChange={e => update(e.target.value)} />;
  const risk = t('长度不限，短密钥易被猜中。推荐使用随机生成的密钥。', 'No length limits. Prefer long random keys.');
  return <fieldset disabled={busy} className="access-tab">
    <style>{`
      .access-tab{border:0;margin:0;padding:0;min-width:0;display:grid;gap:16px;color:#e2e8f0}
      .access-tab section{padding:clamp(14px,3vw,24px);background:#121c2dcc;border:1px solid #334155;border-radius:16px;min-width:0}
      .access-tab h3{font-size:17px;margin:0 0 12px}.access-tab p{font-size:14px;color:#aebed5;line-height:1.65;overflow-wrap:anywhere;margin:10px 0}
      .access-tab .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
      .access-tab input:not([type=checkbox]){min-width:0;flex:1 1 185px;background:#0b1322;color:#fff;border-radius:9px;border:1px solid #475569;padding:11px}
      .access-tab button{background:#23334b;border:1px solid #385171;border-radius:9px;padding:9px 12px;cursor:pointer;color:#eaf3ff;font-size:14px}
      .access-tab button.go{background:#1663ca}.access-tab button:hover{border-color:#6fc9fa}.access-tab button:disabled{opacity:.5;cursor:default}
      .access-tab output{position:sticky;top:10px;z-index:2;padding:12px;border-radius:10px;background:#194461;color:#fff;overflow-wrap:anywhere}
    `}</style>
    {note && <output onClick={() => setNote('')}>{note}</output>}
    {data && <>
    <section>
      <h3>{t('客户端令牌', 'Client keys')} · {data.clients.length}</h3>
      <p>{t('用于第三方工具调用本站 /v1，不是供应商 Key。', 'For /v1 clients, not upstream providers.')} {risk}</p>
      <div className="row">
        {field(edit ? t('修改后的密钥', 'New key') : t('自定义密钥', 'Custom key'), draft, setDraft)}
        <button onClick={() => setDraft(generate())}>{t('随机生成', 'Generate')}</button>
        <button disabled={!draft} onClick={() => copy(draft)}>{t('复制', 'Copy')}</button>
        <button className="go" disabled={!draft} onClick={() => edit ? save('edit', { key: edit, nextKey: draft }) : save('add', { key: draft })}>{edit ? t('保存修改', 'Update') : t('添加令牌', 'Add')}</button>
        {edit && <button onClick={() => { setEdit(''); setDraft(''); }}>{t('取消', 'Cancel')}</button>}
      </div>
      {data.environmentClient && <details><summary>{t('默认客户端密钥仍有效 · 替换', 'Default client key active · Replace')}</summary>
        <p>{t('在上方输入新密钥后点击下方按钮，替换所有环境变量或初始化的默认客户端密钥，仅影响 /v1，不修改后台登录。', 'Enter a new key above to retire all default client keys. Admin login stays unchanged.')}</p>
        <button disabled={!!edit || !draft} onClick={() => confirm(t('所有默认客户端密钥将停止调用，临时令牌也可能失效，继续？', 'Temporary keys may expire. Retire all default client keys?')) && save('replaceBase', { nextKey: draft })}>{t('替换默认密钥', 'Replace default')}</button></details>}
      {data.clients.map(({ key, enabled }, i) => <div className="row" key={i} style={{ borderTop: '1px solid #334155', paddingTop: 12 }}>
        <span style={{ flex: '1 1 150px', color: enabled ? '#6ee7b7' : '#94a3b8' }}>#{i+1} · {key.length > 10 ? `${key.slice(0, 3)}•••${key.slice(-3)}` : '••••••'} {enabled ? t('启用中', 'Active') : t('已禁用', 'Disabled')}</span>
        <button onClick={() => copy(key)}>{t('复制', 'Copy')}</button>
        <button disabled={!enabled} onClick={() => select(key)}>{t('选作测试', 'Select')}</button>
        <button onClick={() => { setEdit(key); setDraft(''); setNote(t('请在上方输入新密钥，编号 ', 'Enter new key for #') + (i+1)); }}>{t('修改', 'Edit')}</button>
        <button onClick={() => save('toggle', { key })}>{enabled ? t('禁用', 'Disable') : t('启用', 'Enable')}</button>
        <button style={{color:'#fda4af'}} onClick={() => confirm(t('确定永久删除此令牌？', 'Delete permanently?')) && save('delete', { key })}>{t('删除', 'Delete')}</button>
      </div>)}
    </section>
    <section>
      <h3>{t('客户端调用测试', 'Client test')}</h3>
      <label><input type="checkbox" checked={data.publicModels} onChange={e => save('visibility', { publicModels: e.target.checked })} /> {t('允许匿名读取模型列表和详情', 'Public model list and details')}</label>
      <p>{base}</p>
      <div className="row">
        {field(t('选择或输入客户端密钥', 'Enter client key'), client, select)}
        <button disabled={!client} onClick={() => test(false)}>{t('拉取模型', 'Fetch models')}</button>
      </div>
      <div className="row">
        <input placeholder={t('选择或填写模型 ID', 'Model ID')} list="client-models" value={model} onChange={e => setModel(e.target.value)} />
        <datalist id="client-models">{models.map(id => <option key={id} value={id} />)}</datalist>
        <button className="go" disabled={!client || !model.trim()} onClick={() => test(true)}>{t('测试聊天（可能计费）', 'Test chat (may bill)')}</button>
        <button disabled={!client || !model.trim()} onClick={() => copy(JSON.stringify({ baseURL: base, apiKey: client, model: model.trim() }, null, 2))}>{t('复制配置（含密钥）', 'Copy config incl. key')}</button>
      </div>
      <p role="status">{result}</p>
    </section>
    <section>
      <h3>{t('修改管理员登录密钥', 'Change admin key')}</h3>
      <p>{t('将替换所有原管理员登录密钥。不会修改客户端密钥，即使两者最初相同。请先保存新密钥。', 'Replaces all previous admin logins, not client keys. Save the new key first.')} {risk}</p>
      <div className="row">
        {field(t('当前管理员密钥', 'Current admin key'), current, setCurrent)}
        {field(t('新管理员密钥', 'New admin key'), next, setNext)}
        {field(t('再次输入新密钥', 'Repeat new key'), repeat, setRepeat)}
      </div>
      {repeat && next !== repeat && <p>{t('两次输入不一致', 'Keys do not match')}</p>}
      <button className="go" disabled={!current || !next || next !== repeat || current === next} onClick={() => confirm(t('临时令牌可能失效。确认已保存新管理员密钥并替换旧密钥？', 'Temporary keys may expire. Replace admin credentials?')) && save('admin', { currentKey: current, nextKey: next })}>{t('确认修改', 'Change admin key')}</button>
    </section>
    </>}
  </fieldset>;
}
