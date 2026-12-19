import { Dexie, type EntityTable } from 'dexie';

export interface CacheRow {
  key: string;
  text: string;
  at: number;
}

export interface HistoryEntry {
  id: number;
  original: string;
  translation: string;
  engineId: string;
  scene: 'selection' | 'quick';
  targetLang: string;
  at: number;
}

/** IndexedDB for the translation cache and Translation History (extension origin only). */
export const db = new Dexie('lite-translator') as Dexie & {
  cache: EntityTable<CacheRow, 'key'>;
  history: EntityTable<HistoryEntry, 'id'>;
};

db.version(1).stores({
  cache: 'key, at',
  history: '++id, at',
});

export const CACHE_MAX_ENTRIES = 30_000;
export const HISTORY_MAX_ENTRIES = 500;
