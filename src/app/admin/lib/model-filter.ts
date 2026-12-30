export type Choice = {
  id: string; displayName?: string; contextWindow?: number; supportsVision?: boolean;
  supportsTools?: boolean; pricing?: {input?: number; output?: number}; pricingSource?: string;
  modalities?: string[]; created?: number;
};
export function family(id: string) {
  const lower = id.toLowerCase();
  if (lower.includes('/')) return lower.split('/')[0];
  return lower.match(/^(?:gpt|o[134]|claude|gemini|deepseek|qwen|kimi|glm|llama|mistral|grok|doubao|mimo)/)?.[0] || 'other';
}
export function freeModel(m: Choice) {
  return /:free$|^openrouter\/free$/i.test(m.id) ||
    (m.pricingSource === 'upstream' && m.pricing?.input === 0 && m.pricing.output === 0);
}
export function purpose(m: Choice) {
  const name = m.id.split('/').pop() || m.id;
  if (/embed|rerank|bge-|vector/i.test(name)) return 'embedding';
  if (m.modalities?.includes('image') || /image|dall-e|flux|stable-diffusion|midjourney/i.test(name)) return 'image';
  if (m.modalities?.includes('audio') || /tts|whisper|audio|speech|transcribe/i.test(name)) return 'audio';
  if (m.modalities?.includes('video') || /video|sora-|veo-/i.test(name)) return 'video';
  if (/coder|codex|coding|code-|devstral/i.test(name)) return 'code';
  if (/reason|thinking|deepseek-r1|^o[134]\b/i.test(name)) return 'reason';
  return 'chat';
}
export const categories = {chat:['对话 / 其他','Chat / Other'],code:['编程','Code'],reason:['推理','Reasoning'],image:['图像生成','Image'],audio:['音频','Audio'],video:['视频','Video'],embedding:['向量 / 重排','Embedding'],vision:['支持图片输入','Vision input'],tools:['支持工具','Tools']};
export function matches(m:Choice, query:string, vendor:string, category:string, free:boolean) {
  if (vendor && family(m.id) !== vendor) return false;
  if (free && !freeModel(m)) return false;
  if (category && !(category === 'vision' ? m.supportsVision : category === 'tools' ? m.supportsTools : purpose(m) === category)) return false;
  const text = `${m.id} ${m.displayName || ''}`.toLowerCase();
  return query.toLowerCase().split(/[\s*]+/).every(term => text.includes(term));
}
export function batch<T extends Choice>(selected:T[], rows:T[], add:boolean) {
  const map = new Map(selected.map(m=>[m.id,m]));
  for (const row of rows) {
    if (!add) map.delete(row.id);
    else if (!map.has(row.id)) map.set(row.id,row);
  }
  return [...map.values()];
}
