import { PROMPT_VERSION } from '@lite/core';
import {
  CACHE_MAX_ENTRIES,
  db,
  HISTORY_MAX_ENTRIES,
  type CacheRow,
  type HistoryEntry,
} from '../db';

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

/** Access times are only refreshed this often: eviction order needs no better, reads stay cheap. */
const TOUCH_AFTER_MS = 24 * 60 * 60_000;

/** Cached translations by key. An unreadable cache counts as empty rather than failing the batch. */
export async function cacheGetMany(keys: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const rows: (CacheRow | undefined)[] = await db.cache.bulkGet(keys).catch(() => []);
  const hits = rows.filter((row): row is CacheRow => row !== undefined);
  const stale = hits.filter((row) => now - row.at > TOUCH_AFTER_MS);
  if (stale.length)
    void db.cache.bulkPut(stale.map((row) => ({ ...row, at: now }))).catch(() => {});
  return new Map(hits.map((row) => [row.key, row.text]));
}

/** Results of one Engine response arrive together, so collect them into one transaction. */
const WRITE_DELAY_MS = 50;
const unwritten = new Map<string, string>();
let writes = 0;

export function cachePut(key: string, text: string) {
  if (!unwritten.size) setTimeout(() => void flushCache().catch(() => {}), WRITE_DELAY_MS);
  unwritten.set(key, text);
}

async function flushCache() {
  const at = Date.now();
  const rows = [...unwritten].map(([key, text]) => ({ key, text, at }));
  unwritten.clear();
  await db.cache.bulkPut(rows);
  // Also on the first write of each worker lifetime: the worker rarely lives for 200 writes.
  const before = writes;
  writes += rows.length;
  if (before === 0 || Math.floor(before / 200) !== Math.floor(writes / 200)) await evictCache();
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

/** Add to Translation History; the same original, Engine and Target Language moves to the top. */
export async function addHistory(entry: Omit<HistoryEntry, 'id' | 'at'>) {
  await db.transaction('rw', db.history, async () => {
    const same = await db.history
      .filter(
        (h) =>
          h.original === entry.original &&
          h.engineId === entry.engineId &&
          h.targetLang === entry.targetLang,
      )
      .primaryKeys();
    await db.history.bulkDelete(same);
    await db.history.add({ ...entry, at: Date.now() });
    const count = await db.history.count();
    if (count > HISTORY_MAX_ENTRIES) {
      const old = await db.history
        .orderBy('at')
        .limit(count - HISTORY_MAX_ENTRIES)
        .primaryKeys();
      await db.history.bulkDelete(old);
    }
  });
}
