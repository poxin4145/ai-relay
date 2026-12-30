import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {it, expect, vi, afterEach} from 'vitest';
import {NextRequest} from 'next/server';
import {PROVIDERS, getAllProviders} from '@/lib/providers';
import {setManagedKeys} from '@/lib/admin/admin-config';
import {POST} from '@/app/api/admin/providers/route';
import ModelPicker from '@/app/admin/components/ModelPicker';
import {batch, matches, freeModel, purpose} from '@/app/admin/lib/model-filter';
import {inferModelMetadata} from '@/lib/providers/model-metadata';
const models=Array.from({length:501},(_,i)=>inferModelMetadata(`${i%2?'deepseek':'other'}/chat-${i}`,{name:`智能助手 ${i}`}));
afterEach(()=>vi.unstubAllEnvs());
it('starts with no upstream even when legacy environment variables exist',async()=>{
  vi.stubEnv('OPENAI_KEYS','legacy');
  expect(Object.keys(PROVIDERS)).toHaveLength(0);
  expect(Object.keys(await getAllProviders(true))).toHaveLength(0);
});
it('does not attach old managed keys to new custom destinations',async()=>{
  vi.stubEnv('RELAY_ADMIN_KEY','unit');
  await setManagedKeys('openai',['old-test']);
  const result=await POST(new NextRequest('http://localhost/api/admin/providers',{method:'POST',headers:{Authorization:'Bearer unit'},body:JSON.stringify({name:'openai',displayName:'New',headerFormat:'openai',baseUrl:'https://example.invalid/v1',modelPrefixes:['x'],createOnly:true})}));
  expect(result.status).toBe(409);
});
it('renders only the first page of 501 models',()=>{
  const html=renderToStaticMarkup(<ModelPicker selected={[]} fetched={models} change={()=>{}} zh busy={false} fetchModels={()=>{}} status=""/>);
  expect(html.match(/class="item /g)).toHaveLength(24);
  expect(html).toContain('501');
});
it('matches vendor and display name, batches across pages without replacing other selections',()=>{
  const rows=models.filter(m=>matches(m,'智能助手','deepseek','chat',false));
  expect(rows).toHaveLength(250);
  const picked=batch([models[0]],rows,true);
  expect(batch(picked,rows,true)).toHaveLength(251);
  expect(batch(picked,rows,false)).toEqual([models[0]]);
  expect(matches(models[1],'*CHAT-1*','','',false)).toBe(true);
});
it('uses verified prices, free suffixes and actual modalities',()=>{
  expect(freeModel(models[0])).toBe(false);
  expect(freeModel({id:'vendor/a:free'})).toBe(true);
  const m=inferModelMetadata('vendor/artist',{pricing:{prompt:'0',completion:'0'} as any,architecture:{output_modalities:['image'],input_modalities:['image']}});
  expect(freeModel(m)).toBe(true);
  expect(purpose(m)).toBe('image');
  expect(matches(m,'','','vision',true)).toBe(true);
});
