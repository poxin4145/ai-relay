// These protocol regression suites exercise explicitly provisioned sample channels.
import { vi } from 'vitest';
vi.mock('@/lib/providers/registry', () => import('./legacy-registry'));
