import { isAllowedProviderBaseUrl } from '@/lib/providers/url-validation';
import {
  deriveProviderIdFromBaseUrl,
  formatProviderDisplayName,
  normalizeProviderId,
  resolveImportedProviderId,
  type ProviderIdentity,
} from '../provider-import';

export type ProviderHeaderFormat = 'openai' | 'anthropic' | 'azure';
export type ProviderTemplateCategory = 'popular' | 'cn' | 'other';

export interface ProviderTemplate {
  id: string;
  label: string;
  shortLabel?: string;
  description: string;
  descriptionZh?: string;
  category?: ProviderTemplateCategory;
  name: string;
  displayName: string;
  baseUrl: string;
  headerFormat: ProviderHeaderFormat;
  modelPrefixes: string[];
  envKeyField: string;
  keyPlaceholder?: string;
  keyHintZh?: string;
  keyHintEn?: string;
  consoleUrl?: string;
  keyOptional?: boolean;
  isCustom?: boolean;
  requiresBaseUrl?: boolean;
  requiresModelPrefixes?: boolean;
}

export interface ProviderTemplateForm {
  id: string;
  displayName: string;
  baseUrl: string;
  headerFormat: ProviderHeaderFormat;
  modelPrefixes: string[];
  envKeyField: string;
}

export interface DraftProviderPayload {
  name: string;
  displayName: string;
  baseUrl: string;
  headerFormat: ProviderHeaderFormat;
  modelPrefixes: string[];
  envKeyField: string;
  userAgent?: string;
  models: Array<{
    id: string;
    displayName: string;
    contextWindow: number;
    maxOutput?: number;
    supportsStream?: boolean;
    supportsVision?: boolean;
    supportsTools?: boolean;
    pricing?: { input: number; output: number };
  }>;
}

export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: 'custom',
    label: '自定义 / Custom',
    shortLabel: '中转站 / 自定义',
    description: 'Manual provider configuration for any compatible upstream',
    descriptionZh: '任意第三方中转站（NewAPI / OneAPI / 公益站等），只需填网址和 Key',
    category: 'popular',
    name: '',
    displayName: '',
    baseUrl: '',
    headerFormat: 'openai',
    modelPrefixes: [],
    envKeyField: '',
    keyPlaceholder: 'sk-...',
    keyHintZh: '填写中转站地址和 API Key，再拉取并选择模型',
    keyHintEn: 'Enter your relay URL & API Key — then select models',
    isCustom: true,
    requiresBaseUrl: true,
    requiresModelPrefixes: true,
  },
];

export function findProviderTemplate(templateId: string): ProviderTemplate | undefined {
  return PROVIDER_TEMPLATES.find((template) => template.id === templateId);
}

export function buildEnvKeyField(providerId: string): string {
  return providerId.trim() ? `${providerId.trim().toUpperCase()}_KEYS` : '';
}

export function applyProviderTemplate(template: ProviderTemplate): ProviderTemplateForm {
  return {
    id: template.name,
    displayName: template.displayName,
    baseUrl: template.baseUrl,
    headerFormat: template.headerFormat,
    modelPrefixes: [...template.modelPrefixes],
    envKeyField: template.envKeyField,
  };
}

export function parseModelPrefixes(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((prefix) => prefix.trim())
    .filter(Boolean);
}

export function buildDraftProvider(input: {
  id: string;
  displayName: string;
  baseUrl: string;
  headerFormat: ProviderHeaderFormat;
  modelPrefixesText: string;
  userAgent?: string;
  models: DraftProviderPayload['models'];
}): DraftProviderPayload {
  const name = input.id.trim();
  const userAgent = input.userAgent?.trim();
  return {
    name,
    displayName: input.displayName.trim(),
    baseUrl: input.baseUrl.trim(),
    headerFormat: input.headerFormat,
    modelPrefixes: parseModelPrefixes(input.modelPrefixesText),
    envKeyField: buildEnvKeyField(name),
    userAgent: userAgent || undefined,
    models: input.models,
  };
}

export const buildDraftProviderFromForm = buildDraftProvider;

export function validateApiKeyInput(apiKey: string): string | null {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return 'missing-api-key';
  }
  if (/\s/.test(trimmed)) {
    return 'api-key-has-space';
  }
  return null;
}

export const isAllowedBaseUrl = isAllowedProviderBaseUrl;

export function validateDraftProvider(provider: DraftProviderPayload): string | null {
  if (!provider.name.trim() || !/^[a-zA-Z0-9_]+$/.test(provider.name.trim())) {
    return 'invalid-provider-id';
  }
  if (!provider.displayName.trim()) {
    return 'missing-display-name';
  }
  if (!isAllowedBaseUrl(provider.baseUrl)) {
    return 'invalid-base-url';
  }
  if (!provider.modelPrefixes.length) {
    return 'missing-model-prefixes';
  }
  return null;
}

/**
 * Translate internal validation error codes into friendly, actionable guidance.
 */
export function formatValidationError(
  code: string | null | undefined,
  lang: 'zh' | 'en'
): string {
  if (!code) return '';
  const zh: Record<string, string> = {
    'missing-api-key': '请先粘贴 API Key',
    'api-key-has-space': 'API Key 中不能包含空格或换行，请检查粘贴内容',
    'invalid-provider-id': '供应商 ID 仅支持英文字母、数字和下划线（可在高级设置中调整）',
    'missing-display-name': '请填写供应商名称',
    'invalid-base-url': '接口地址必须以 https:// 开头（本机 Ollama 允许 http://127.0.0.1 或 localhost）',
    'missing-model-prefixes': '请填写至少一个模型前缀，或先点击“自动识别模型”',
  };
  const en: Record<string, string> = {
    'missing-api-key': 'Please paste an API Key first.',
    'api-key-has-space': 'API Key cannot contain spaces or line breaks.',
    'invalid-provider-id': 'Provider ID must contain only letters, numbers, and underscores (see Advanced Settings).',
    'missing-display-name': 'Please enter a provider name.',
    'invalid-base-url': 'Base URL must start with https:// (local http://localhost or 127.0.0.1 is allowed for Ollama).',
    'missing-model-prefixes': 'Enter at least one model prefix, or click "Auto-detect models" first.',
  };
  const dict = lang === 'zh' ? zh : en;
  return dict[code] || code;
}

/**
 * Detects whether a pasted string looks like a Cherry Studio import link
 * or NewAPI channel JSON so beginners can paste it anywhere.
 */
export function detectSmartPaste(input: string): 'cherrystudio' | 'newapi-json' | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^cherrystudio:\/\/providers\/api-keys/i.test(trimmed)) {
    return 'cherrystudio';
  }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      const hasUrl = typeof parsed?.url === 'string' || typeof parsed?.baseUrl === 'string';
      const hasKey = typeof parsed?.key === 'string' || typeof parsed?.apiKey === 'string';
      if (hasUrl && hasKey) return 'newapi-json';
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Generates a clean, collision-free Provider ID and Display Name for a custom provider
 * from the Base URL or user-entered Display Name so beginners never have to craft IDs manually.
 */
export function autoGenerateCustomProviderIdentity(
  baseUrl: string,
  displayName: string,
  existingProviders: ProviderIdentity[]
): { id: string; displayName: string } {
  const trimmedName = displayName.trim();
  const trimmedUrl = baseUrl.trim();
  let rawBase = '';

  if (trimmedUrl) {
    try {
      // Only derive from URL when it parses as a real URL with hostname
      const parsed = new URL(trimmedUrl);
      if (parsed.hostname) {
        rawBase = deriveProviderIdFromBaseUrl(trimmedUrl);
      }
    } catch {
      rawBase = '';
    }
  }

  if (!rawBase && trimmedName) {
    const asciiCandidate = normalizeProviderId(trimmedName);
    rawBase = asciiCandidate !== 'newapi' ? asciiCandidate : 'custom_relay';
  }

  const candidateId = rawBase || 'custom_relay';
  const safeId = resolveImportedProviderId(candidateId, existingProviders);
  const safeDisplayName = trimmedName || formatProviderDisplayName(rawBase || safeId);

  return {
    id: safeId,
    displayName: safeDisplayName,
  };
}
