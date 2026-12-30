'use client';
import React, { useMemo, useState, useRef } from 'react';
import { Search, Plus, ChevronLeft, ChevronRight, RotateCcw, ListChecks, ListMinus, Trash2, Download } from 'lucide-react';
import { batch, categories, family, freeModel, matches, purpose } from '../lib/model-filter';
import { inferModelMetadata, formatTokenCountCompact } from '@/lib/providers/model-metadata';
import type { ModelInfo } from '@/lib/providers/types';

export default function ModelPicker({ selected, fetched, change, zh, busy, fetchModels, status }: {
  selected: ModelInfo[]; fetched: ModelInfo[]; change: (rows: ModelInfo[]) => void; zh: boolean;
  busy: boolean; fetchModels: () => void; status: string;
}) {
  const t = (a:string,b:string) => zh ? a : b;
  const [q, search] = useState('');
  const [vendor, setVendor] = useState('');
  const [type, setType] = useState('');
  const [only, setOnly] = useState(false);
  const [free, setFree] = useState(false);
  const [manual, setManual] = useState('');
  const [page, setPage] = useState(0);
  const anchor = useRef<HTMLDivElement>(null);
  const ids = useMemo(()=>new Set(selected.map(m=>m.id)),[selected]);
  const all = useMemo(()=>batch(selected,fetched,true).sort((a,b)=>family(a.id).localeCompare(family(b.id)) || a.id.localeCompare(b.id,undefined,{numeric:true})),[selected,fetched]);
  const vendors = [...new Set(all.map(m=>family(m.id)))];
  const rows = all.filter(m=>(!only || ids.has(m.id)) && matches(m,q,vendor,type,free));
  const pages = Math.max(1, Math.ceil(rows.length/24));
  const index = Math.min(page,pages-1);
  const slice = rows.slice(index*24,index*24+24);
  const reset = () => {search('');setVendor('');setType('');setOnly(false);setFree(false);setPage(0);};
  function add() {
    const list = manual.trim().split(/[\s,，]+/).filter(Boolean);
    if (busy || !list.length) return;
    const lookup = new Map(all.map(m=>[m.id,m]));
    change(batch(selected,list.map(id=>lookup.get(id) || inferModelMetadata(id)),true));
    reset();setOnly(true);setManual('');
  }
  function go(n:number) { setPage(n); anchor.current?.scrollIntoView({block:'start'}); }
  return <div className="mp" data-section="provider-models-list" ref={anchor}>
    <style>{`
      .mp{border-top:1px solid #ffffff24;padding-top:12px;display:grid;gap:10px;grid-template-columns:minmax(0,1fr);min-width:0;flex-shrink:0;color:#e2e8f0;font-size:13px}
      .mp *{min-width:0;box-sizing:border-box}.mp .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.mp .fill{flex:1 1 110px}
      .mp input:not([type=checkbox]),.mp select,.mp button{color:inherit;background:#111827;border:1px solid #ffffff30;border-radius:6px;min-height:36px;padding:6px 9px;font:inherit;max-width:100%}
      .mp button,.mp label{display:inline-flex;gap:5px;align-items:center;cursor:pointer}.mp button:hover{border-color:#6ee7b7}.mp button:disabled{opacity:.45;cursor:default}
      .mp input[type=checkbox]{width:16px;height:16px;accent-color:#34d399;flex:none}.mp small{color:#a5b4c8;overflow-wrap:anywhere;font-size:12px}.mp .item{display:flex;gap:8px;width:100%;padding:9px 2px;border-bottom:1px solid #ffffff12;overflow-wrap:anywhere}.mp .item:hover{background:#ffffff08}
      .mp .group{color:#7dd3fc;font-weight:600;padding:8px 0;background:#ffffff06}.mp .active{color:#6ee7b7}.mp svg{flex:none;width:16px;height:16px}.mp .meta{display:flex;gap:6px;flex-wrap:wrap;margin-top:3px}
    `}</style>
    <div className="bar"><strong className="fill">{t('供应商支持的模型','Models')} · {all.length}</strong>
      <button type="button" disabled={busy} onClick={fetchModels}><Download/>{t('从供应商拉取','Fetch models')}</button></div>
    {status && <small role="status">{status}</small>}
    <div className="bar"><Search/><input type="search" className="fill" value={q} placeholder={t('搜索名称或模型 ID','Search name or ID')} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>{search(e.target.value);setPage(0);}} />
      <button type="button" title={t('重置筛选','Reset filters')} onClick={reset}><RotateCcw/></button></div>
    <div className="bar">
      <select className="fill" aria-label={t('厂商','Vendor')} value={vendor} onChange={e=>{setVendor(e.target.value);setPage(0);}}><option value="">{t('全部厂商','All vendors')}</option>{vendors.map(v=><option key={v} value={v}>{v}</option>)}</select>
      <select className="fill" aria-label={t('分类','Category')} value={type} onChange={e=>{setType(e.target.value);setPage(0);}}><option value="">{t('全部分类','All categories')}</option>{Object.entries(categories).map(([v,label])=><option key={v} value={v}>{label[zh?0:1]}</option>)}</select>
    </div>
    <div className="bar"><label><input type="checkbox" checked={only} onChange={e=>{setOnly(e.target.checked);setPage(0);}}/>{t('仅已选','Selected')} ({selected.length})</label><label><input type="checkbox" checked={free} onChange={e=>{setFree(e.target.checked);setPage(0);}}/>{t('仅免费','Free only')}</label><small>{t('匹配','Matches')} {rows.length}</small></div>
    <div className="bar">
      <button type="button" disabled={busy || !rows.length} onClick={()=>change(batch(selected,rows,true))}><ListChecks/>{t('全选匹配','Select matches')}</button>
      <button type="button" disabled={busy || !rows.length} onClick={()=>change(batch(selected,rows,false))}><ListMinus/>{t('取消匹配','Deselect matches')}</button>
      <button type="button" disabled={busy || !selected.length} title={t('清空已选','Clear selected')} onClick={()=>{if(confirm(t('清空本次选择？','Clear selection?')))change([]);}}><Trash2/></button>
    </div>
    <div className="bar"><input className="fill" placeholder={t('手动输入模型 ID','Model ID')} value={manual} onChange={e=>setManual(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!e.nativeEvent.isComposing)add();}}}/><button type="button" disabled={busy || !manual.trim()} onClick={add}><Plus/>{t('添加模型','Add model')}</button></div>
    <div data-section="provider-models-items">
      {!slice.length && <small>{all.length?t('无匹配模型','No matches'):t('暂无模型','No models')}</small>}
      {slice.map((m,i)=>{
        const v=family(m.id), checked=ids.has(m.id);
        return <React.Fragment key={m.id}>
          {(!i || v!==family(slice[i-1].id)) && <div className="group">{v==='other'?t('其他','Other'):v}</div>}
          <label className={'item '+(checked?'active':'')}><input type="checkbox" disabled={busy} checked={checked} value={m.id} onChange={()=>change(batch(selected,[m],!checked))}/>
            <span style={{flex:1}}>{m.displayName || m.id}
              {m.displayName && m.displayName!==m.id && <small style={{display:'block'}}>{m.id}</small>}
              <small className="meta">{categories[purpose(m)][zh?0:1]} {m.contextWindow && formatTokenCountCompact(m.contextWindow)} {freeModel(m)?t('免费','Free'):m.pricingSource==='upstream' && m.pricing ? `$${m.pricing.input} / $${m.pricing.output}`:''}</small>
            </span>
          </label>
          {checked && <details><summary style={{cursor:'pointer',fontSize:12,color:'#9ca3af'}}>{t('编辑显示名称','Edit display name')}</summary><input style={{width:'100%'}} disabled={busy} value={selected.find(x=>x.id===m.id)?.displayName || ''} onChange={e=>change(selected.map(x=>x.id===m.id?{...x,displayName:e.target.value}:x))}/></details>}
        </React.Fragment>;
      })}
    </div>
    {pages>1 && <div className="bar" style={{justifyContent:'space-between'}}><button type="button" title={t('上一页','Previous')} disabled={!index} onClick={()=>go(index-1)}><ChevronLeft/></button>{index+1} / {pages}<button type="button" title={t('下一页','Next')} disabled={index>=pages-1} onClick={()=>go(index+1)}><ChevronRight/></button></div>}
  </div>;
}
