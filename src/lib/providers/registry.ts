import type { ProviderConfig } from './types';

// Deployments start empty. The resolver loads user-defined providers from storage.
export const PROVIDERS: Record<string, ProviderConfig> = {};
export const PROVIDER_NAMES = Object.keys(PROVIDERS);
