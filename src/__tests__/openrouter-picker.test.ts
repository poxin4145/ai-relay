import { describe, expect, it, vi, afterEach } from 'vitest';
import { discoverModels, endpoints } from '@/app/admin/lib/openrouter-picker';
import { family, freeModel, batch, matches } from '@/app/admin/lib/model-filter';

describe('OpenRouter catalog picker', () => {
  afterEach(() => vi.restoreAllMocks());

  it('normalizes per-token prices to per-million and keeps only real numbers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [
      { id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek Flash', context_length: 1048576,
        pricing: { prompt: '0.00000015', completion: '0.0000006' }, architecture: { input_modalities: ['text'], output_modalities: ['text'] },
        supported_parameters: ['tools'], modalities: ['text'] },
      { id: 'vendor/free:free', name: 'Free', pricing: { prompt: '0', completion: '0' } },
    ] })));
    const result = await discoverModels();
    expect(result.total).toBe(2);
    expect(result.models[0]).toMatchObject({ id: 'deepseek/deepseek-v4.1-flash', contextLength: 1048576, pricing: { input: 0.15, output: 0.6 }, supportsTools: true });
    expect(result.models[0].name).toBe('DeepSeek Flash');
    expect(freeModel(result.models[1])).toBe(true);
    expect(freeModel(result.models[0])).toBe(false);
  });

  it('queries endpoints with segmented URL encoding preserving author slash and tilde', async () => {
    const mock = vi.fn(async () => Response.json({ data: { endpoints: [
      { tag: 'baidu/fp8', provider_name: 'Baidu', context_length: 131072, pricing: { prompt: '0.00000003', completion: '0.00000012' }, uptime_last_30m: 99.9, latency_last_30m: { p50: 480 } },
    ] } }));
    vi.stubGlobal('fetch', mock);
    const rows = await endpoints('~deepseek/deepseek-v4.1-flash');
    expect(mock).toHaveBeenCalledWith('https://openrouter.ai/api/v1/models/~deepseek/deepseek-v4.1-flash/endpoints', expect.objectContaining({ cache: 'no-store' }));
    expect(rows[0]).toMatchObject({ tag: 'baidu/fp8', name: 'Baidu', input: 0.03, output: 0.12, uptime: 99.9, latency: 480 });
    await expect(endpoints('bad model')).rejects.toThrow('Invalid model ID');
  });

  it('filters models by vendor, multi-keyword search, free flag and category', () => {
    const models = [
      { id: 'deepseek/deepseek-chat', name: 'DeepSeek Chat', supportsTools: true },
      { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1', supportsTools: true },
      { id: 'google/gemini-image', name: 'Gemini Image', modalities: ['image'] },
    ];
    expect(family(models[0].id)).toBe('deepseek');
    expect(matches(models[0] as any, '*chat*', '', '', false)).toBe(true);
    expect(matches(models[1] as any, 'deepseek', 'google', '', false)).toBe(false);
    expect(matches(models[2] as any, '', '', 'image', false)).toBe(true);
    expect(batch([models[0] as any], [models[0], models[1]] as any, true)).toHaveLength(2);
  });
});
