import { describe, expect, it } from 'vitest';
import {
  PROVIDER_TEMPLATES,
  applyProviderTemplate,
  buildEnvKeyField,
  findProviderTemplate,
  validateDraftProvider,
  parseModelPrefixes,
  buildDraftProvider,
} from '@/app/admin/components/provider-templates';

describe('provider templates', () => {
  it('only offers an empty, manual upstream', () => {
    expect(PROVIDER_TEMPLATES.map(t => t.id)).toEqual(['custom']);
    expect(findProviderTemplate('openai')).toBeUndefined();
    expect(applyProviderTemplate(PROVIDER_TEMPLATES[0])).toMatchObject({id:'',baseUrl:'',modelPrefixes:[]});
  });

  it('marks custom template as requiring the full manual form', () => {
    const template = findProviderTemplate('custom');

    expect(template?.isCustom).toBe(true);
    expect(template?.baseUrl).toBe('');
    expect(template?.modelPrefixes).toEqual([]);
  });

  it('builds env key field from custom provider id', () => {
    expect(buildEnvKeyField('my_provider')).toBe('MY_PROVIDER_KEYS');
    expect(buildEnvKeyField('')).toBe('');
  });

  it('validates draft provider payload before test/save', () => {
    const validDraft = {
      name: 'openai',
      displayName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      headerFormat: 'openai' as const,
      modelPrefixes: ['gpt-'],
      envKeyField: 'OPENAI_KEYS',
      models: [],
    };

    expect(validateDraftProvider(validDraft)).toBeNull();
    expect(validateDraftProvider({ ...validDraft, name: 'bad-id' })).toBe('invalid-provider-id');
    expect(validateDraftProvider({ ...validDraft, baseUrl: 'http://api.openai.com/v1' })).toBe('invalid-base-url');
    // Local/LAN Ollama HTTP endpoints must be allowed
    expect(validateDraftProvider({ ...validDraft, baseUrl: 'http://127.0.0.1:11434/v1' })).toBeNull();
    expect(validateDraftProvider({ ...validDraft, baseUrl: 'http://localhost:11434/v1' })).toBeNull();
    expect(validateDraftProvider({ ...validDraft, modelPrefixes: [] })).toBe('missing-model-prefixes');
  });

  it('parses model prefixes from comma or newline separated input', () => {
    expect(parseModelPrefixes('gpt-, gpt-5.5-\n text-embedding-')).toEqual(['gpt-', 'gpt-5.5-', 'text-embedding-']);
    expect(parseModelPrefixes('  ,\n  ')).toEqual([]);
  });

  it('builds a draft provider payload including env key field and models', () => {
    const draft = buildDraftProvider({
      id: 'custom_openai',
      displayName: 'Custom OpenAI',
      baseUrl: 'https://proxy.example.com/v1',
      headerFormat: 'openai',
      modelPrefixesText: 'gpt-, gpt-5.4-',
      models: [{ id: 'gpt-5.4', displayName: 'GPT-5.4', contextWindow: 128000 }],
    });

    expect(draft).toMatchObject({
      name: 'custom_openai',
      displayName: 'Custom OpenAI',
      baseUrl: 'https://proxy.example.com/v1',
      headerFormat: 'openai',
      envKeyField: 'CUSTOM_OPENAI_KEYS',
      modelPrefixes: ['gpt-', 'gpt-5.4-'],
      models: [{ id: 'gpt-5.4', displayName: 'GPT-5.4', contextWindow: 128000 }],
    });
  });
});
