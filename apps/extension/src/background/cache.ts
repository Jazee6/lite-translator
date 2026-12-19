import { PROMPT_VERSION } from '@lite/core';
import { CACHE_MAX_ENTRIES, db, HISTORY_MAX_ENTRIES, type HistoryEntry } from '../db';

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface CacheKeyParts {
  engineId: string;
  sourceLang?: string;
  targetLang: string;
  /** AI engines only: hash input of the Term List and Custom Prompt in effect. */
  aiContext?: string;
  text: string;
}

export function cacheKey(p: CacheKeyParts): Promise<string> {
  return sha256(
    JSON.stringify([
      p.engineId,
      p.sourceLang ?? '',
      p.targetLang,
      p.aiContext === undefined ? '' : `${PROMPT_VERSION}:${p.aiContext}`,
      p.text,
    ]),
  );
}

export async function cacheGet(key: string): Promise<string | undefined> {
  const row = await db.cache.get(key);
  if (!row) return undefined;
  void db.cache.update(key, { at: Date.now() }).catch(() => {});
  return row.text;
}

let writes = 0;
export async function cachePut(key: string, text: string) {
  await db.cache.put({ key, text, at: Date.now() });
  // Also on the first write of each worker lifetime: the worker rarely lives for 200 writes.
  if (writes++ % 200 === 0) await evictCache();
}

async function evictCache() {
  const count = await db.cache.count();
  if (count <= CACHE_MAX_ENTRIES) return;
  const stale = await db.cache
    .orderBy('at')
    .limit(count - Math.floor(CACHE_MAX_ENTRIES * 0.9))
    .primaryKeys();
  await db.cache.bulkDelete(stale);
}

export async function addHistory(entry: Omit<HistoryEntry, 'id' | 'at'>) {
  await db.history.add({ ...entry, at: Date.now() });
  const count = await db.history.count();
  if (count > HISTORY_MAX_ENTRIES) {
    const old = await db.history
      .orderBy('at')
      .limit(count - HISTORY_MAX_ENTRIES)
      .primaryKeys();
    await db.history.bulkDelete(old);
  }
}
