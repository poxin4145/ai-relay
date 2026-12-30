import { getKV } from './admin-config';
import { getCFEnv, getCFEnvSync, isCloudflareSync } from '../cf-env';
import { ensureD1Schema } from '../db/d1-schema';

// Separate from runtime settings, backups and client exports. Never cache admin credentials.
const ADMIN = 'admin:access:login';
const PRIVATE = 'admin:access:private-models';

async function accessRecord(id: string, value?: string): Promise<string | null> {
  const db = isCloudflareSync() ? (getCFEnvSync() || await getCFEnv())?.DB : null;
  const serialized = JSON.stringify({ value });
  let raw: unknown;
  if (db) {
    await ensureD1Schema(db);
    if (value !== undefined) {
      await db.prepare('INSERT INTO config_flags (key,value,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP').bind(id, serialized).run();
      return value;
    }
    raw = (await db.prepare('SELECT value FROM config_flags WHERE key = ?').bind(id).first<{value:string}>())?.value;
  } else {
    const kv = await getKV();
    if (!kv) {
      if (value !== undefined) throw new Error('No storage');
      return null;
    }
    if (value !== undefined) {
      await kv.set(id, serialized);
      if (typeof kv.storagePath === 'string') await kv.flush();
      return value;
    }
    raw = await kv.get(id);
  }
  if (raw == null) return null;
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (typeof parsed?.value !== 'string' || !parsed.value) throw new Error('Invalid access policy');
  return parsed.value;
}

export const signingOverride = (key?: string) => accessRecord('admin:access:signing', key);
export const adminOverride = (key?: string) => accessRecord(ADMIN, key);
export const modelsPublic = async (visible?: boolean) =>
  (await accessRecord(PRIVATE, visible === undefined ? undefined : visible ? 'no' : 'yes')) !== 'yes';

export function validKey(key: unknown): key is string {
  return typeof key === 'string' && /^[!-~]+$/.test(key) && !key.includes(',') && !key.startsWith('sk-relay-temp-');
}
