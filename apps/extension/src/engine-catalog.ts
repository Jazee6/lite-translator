import type { EngineKind } from '@lite/core';
import { aiEngineId } from '@lite/engines';
import { t } from './i18n';
import {
  DEFAULT_ENGINE_ID,
  FREE_ENGINE_IDS,
  getGeneral,
  getOfficialKeys,
  listProviders,
  type GeneralSettings,
  type OfficialKeys,
  type ProviderSetting,
} from './settings';

export interface EngineInfo {
  id: string;
  kind: EngineKind;
  label: string;
}

export interface EngineConfig {
  general: GeneralSettings;
  keys: OfficialKeys;
  providers: ProviderSetting[];
}

export async function loadEngineConfig(): Promise<EngineConfig> {
  const [general, keys, providers] = await Promise.all([
    getGeneral(),
    getOfficialKeys(),
    listProviders(),
  ]);
  return { general, keys, providers };
}

/**
 * The first of the requested engine and the default engine that still exists, else the built-in
 * default: a deleted provider/model or a cleared key must not leave every translation failing.
 */
export function resolveEngineId(requested: string | undefined, cfg: EngineConfig): string {
  const ids = new Set(engineInfos(cfg).map((e) => e.id));
  return (
    [requested, cfg.general.defaultEngineId].find((id) => id && ids.has(id)) ?? DEFAULT_ENGINE_ID
  );
}

/** Engines the user can pick right now, in display order. */
export function engineInfos(cfg: EngineConfig): EngineInfo[] {
  const list: EngineInfo[] = [
    { id: 'microsoft-free', kind: 'free-mt', label: t('engineMicrosoftFree') },
    { id: 'google-free', kind: 'free-mt', label: t('engineGoogleFree') },
    { id: 'builtin', kind: 'builtin', label: t('engineBuiltin') },
  ];
  if (cfg.keys.azureKey) list.push({ id: 'azure', kind: 'official-mt', label: 'Azure Translator' });
  if (cfg.keys.googleCloudKey)
    list.push({ id: 'google-cloud', kind: 'official-mt', label: 'Google Cloud' });
  for (const p of cfg.providers) {
    for (const m of p.models)
      list.push({ id: aiEngineId(p.id, m), kind: 'ai', label: `${p.name} / ${m}` });
  }
  return list;
}

export async function listEngineInfos(): Promise<EngineInfo[]> {
  return engineInfos(await loadEngineConfig());
}

/** The requested engine followed, for Free MT only, by the rest of the Fallback Order. */
export function engineChain(id: string, cfg: EngineConfig): string[] {
  const free = cfg.general.fallbackOrder.filter(
    (e) => !cfg.general.disabledFreeEngines.includes(e),
  );
  if (!(FREE_ENGINE_IDS as readonly string[]).includes(id)) return [id];
  return [id, ...free.filter((e) => e !== id)];
}
