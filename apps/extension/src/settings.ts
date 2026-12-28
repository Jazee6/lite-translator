import { storage } from '#imports';
import { emptyRules, type AutoTranslateRules, type TermEntry } from '@lite/core';
import type { ProviderConfig } from '@lite/engines';
import { defaultTargetLanguage } from './languages';
import * as v from 'valibot';

export type DisplayMode = 'bilingual' | 'translation-only';
export type TranslationStyle = 'muted' | 'underline' | 'highlight' | 'blur' | 'plain';
export type SelectionTrigger = 'off' | 'button' | 'instant' | 'modifier';
export type Theme = 'system' | 'light' | 'dark';

export const FREE_ENGINE_IDS = ['microsoft-free', 'google-free'] as const;
export const DEFAULT_ENGINE_ID = 'microsoft-free';

export interface GeneralSettings {
  targetLang: string;
  /** Target Language of Quick Translation; falls back to targetLang until the user picks one there. */
  quickTargetLang?: string;
  /** Engines last compared in Quick Translation; the Default Engine until the user picks some. */
  quickEngineIds?: string[];
  defaultEngineId: string;
  displayMode: DisplayMode;
  translationStyle: TranslationStyle;
  selectionTrigger: SelectionTrigger;
  theme: Theme;
  /** Fallback Order among Free MT engines. */
  fallbackOrder: string[];
  disabledFreeEngines: string[];
  googleFreeClient: string;
}

export function defaultGeneral(): GeneralSettings {
  return {
    targetLang: defaultTargetLanguage(),
    defaultEngineId: DEFAULT_ENGINE_ID,
    displayMode: 'bilingual',
    translationStyle: 'muted',
    selectionTrigger: 'off',
    theme: 'system',
    fallbackOrder: [...FREE_ENGINE_IDS],
    disabledFreeEngines: [],
    googleFreeClient: 'at',
  };
}

export interface OfficialKeys {
  azureKey?: string;
  azureRegion?: string;
  googleCloudKey?: string;
}

export interface ProviderSetting extends ProviderConfig {
  models: string[];
}

/** chrome.storage.sync limits a single item to 8 KB (key + JSON value). */
const SYNC_ITEM_LIMIT = 8192;

function assertSyncSize(key: string, value: unknown) {
  const size = new Blob([key + JSON.stringify(value)]).size;
  if (size > SYNC_ITEM_LIMIT) throw new Error(`${key} is ${size} bytes, over the 8 KB sync limit`);
}

const generalItem = storage.defineItem<Partial<GeneralSettings>>('sync:general', {
  fallback: {},
  version: 1,
});
const officialKeysItem = storage.defineItem<OfficialKeys>('sync:officialKeys', {
  fallback: {},
  version: 1,
});
const providerIdsItem = storage.defineItem<string[]>('sync:providerIds', {
  fallback: [],
  version: 1,
});
const autoRulesItem = storage.defineItem<AutoTranslateRules>('sync:autoRules', {
  fallback: { alwaysSites: [], neverSites: [], alwaysLanguages: [] },
  version: 1,
});
/** Unsent Quick Translation input: a popup closes on blur. In memory only, gone with the browser. */
const quickDraftItem = storage.defineItem<string>('session:quickDraft', { fallback: '' });
const termsItem = storage.defineItem<TermEntry[]>('local:terms', { fallback: [], version: 1 });
const customPromptItem = storage.defineItem<string>('local:customPrompt', {
  fallback: '',
  version: 1,
});

export async function getGeneral(): Promise<GeneralSettings> {
  return { ...defaultGeneral(), ...(await generalItem.getValue()) };
}

export async function patchGeneral(patch: Partial<GeneralSettings>): Promise<GeneralSettings> {
  const next = { ...(await generalItem.getValue()), ...patch };
  assertSyncSize('general', next);
  await generalItem.setValue(next);
  return { ...defaultGeneral(), ...next };
}

export const watchGeneral = (cb: () => void) => generalItem.watch(cb);
export const watchAutoRules = (cb: () => void) => autoRulesItem.watch(cb);

export const getOfficialKeys = () => officialKeysItem.getValue();
export async function setOfficialKeys(keys: OfficialKeys) {
  assertSyncSize('officialKeys', keys);
  await officialKeysItem.setValue(keys);
}

const providerKey = (id: string) => `sync:provider:${id}` as const;

export async function listProviders(): Promise<ProviderSetting[]> {
  const ids = await providerIdsItem.getValue();
  const items = await storage.getItems(ids.map(providerKey));
  return items
    .map((i) => i.value as ProviderSetting | null)
    .filter((p): p is ProviderSetting => !!p);
}

export async function saveProvider(p: ProviderSetting) {
  assertSyncSize(providerKey(p.id), p);
  await storage.setItem(providerKey(p.id), p);
  const ids = await providerIdsItem.getValue();
  if (!ids.includes(p.id)) await providerIdsItem.setValue([...ids, p.id]);
}

export async function deleteProvider(id: string) {
  await storage.removeItem(providerKey(id));
  await providerIdsItem.setValue((await providerIdsItem.getValue()).filter((x) => x !== id));
}

export const getAutoRules = () => autoRulesItem.getValue();
export async function setAutoRules(rules: AutoTranslateRules) {
  assertSyncSize('autoRules', rules);
  await autoRulesItem.setValue(rules);
}

/** Edit the stored rules rather than a page's copy, so changes made elsewhere are kept. */
export async function updateAutoRules(
  change: (rules: AutoTranslateRules) => AutoTranslateRules,
): Promise<AutoTranslateRules> {
  const next = change({ ...emptyRules(), ...(await getAutoRules()) });
  await setAutoRules(next);
  return next;
}

export const getQuickDraft = () => quickDraftItem.getValue();
export const setQuickDraft = (s: string) => quickDraftItem.setValue(s);

export const getTerms = () => termsItem.getValue();
export const setTerms = (terms: TermEntry[]) => termsItem.setValue(terms);
export const getCustomPrompt = () => customPromptItem.getValue();
export const setCustomPrompt = (s: string) => customPromptItem.setValue(s);

/** Everything exportable as a JSON backup (keys included only on request). */
export async function exportAll(includeKeys: boolean) {
  const providers = await listProviders();
  return {
    version: 1,
    general: await getGeneral(),
    autoRules: await getAutoRules(),
    terms: await getTerms(),
    customPrompt: await getCustomPrompt(),
    officialKeys: includeKeys ? await getOfficialKeys() : {},
    providers: providers.map((p) => (includeKeys ? p : { ...p, apiKey: '' })),
  };
}

const BackupSchema = v.object({
  version: v.literal(1),
  general: v.optional(
    v.partial(
      v.object({
        targetLang: v.string(),
        quickTargetLang: v.string(),
        quickEngineIds: v.array(v.string()),
        defaultEngineId: v.string(),
        displayMode: v.picklist(['bilingual', 'translation-only']),
        translationStyle: v.picklist(['muted', 'underline', 'highlight', 'blur', 'plain']),
        selectionTrigger: v.picklist(['off', 'button', 'instant', 'modifier']),
        theme: v.picklist(['system', 'light', 'dark']),
        fallbackOrder: v.array(v.string()),
        disabledFreeEngines: v.array(v.string()),
        googleFreeClient: v.string(),
      }),
    ),
  ),
  autoRules: v.optional(
    v.object({
      alwaysSites: v.array(v.string()),
      neverSites: v.array(v.string()),
      alwaysLanguages: v.array(v.string()),
    }),
  ),
  terms: v.optional(v.array(v.object({ source: v.string(), target: v.string() }))),
  customPrompt: v.optional(v.string()),
  officialKeys: v.optional(
    v.object({
      azureKey: v.optional(v.string()),
      azureRegion: v.optional(v.string()),
      googleCloudKey: v.optional(v.string()),
    }),
  ),
  providers: v.optional(
    v.array(
      v.object({
        id: v.pipe(v.string(), v.minLength(1)),
        name: v.string(),
        protocol: v.picklist(['openai-compatible', 'anthropic', 'gemini']),
        baseURL: v.string(),
        apiKey: v.string(),
        models: v.array(v.string()),
        headers: v.optional(v.record(v.string(), v.string())),
      }),
    ),
  ),
});

/** Restore a backup made by exportAll; validates first so bad data never reaches sync storage. */
export async function importBackup(data: unknown) {
  const backup = v.parse(BackupSchema, data);
  if (backup.general) await patchGeneral(backup.general);
  if (backup.autoRules) await setAutoRules(backup.autoRules);
  if (backup.terms) await setTerms(backup.terms);
  if (backup.customPrompt !== undefined) await setCustomPrompt(backup.customPrompt);
  if (backup.officialKeys && Object.keys(backup.officialKeys).length)
    await setOfficialKeys(backup.officialKeys);
  if (backup.providers?.length) {
    const existing = await listProviders();
    for (const p of backup.providers) {
      // Backups made without keys must not wipe a key already stored on this device.
      const apiKey = p.apiKey || existing.find((e) => e.id === p.id)?.apiKey || '';
      await saveProvider({ ...p, apiKey });
    }
  }
}
