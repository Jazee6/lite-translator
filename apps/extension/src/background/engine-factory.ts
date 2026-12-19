import type { Engine } from '@lite/core';
import {
  createAiEngine,
  createAzureEngine,
  createBuiltinEngine,
  createGoogleCloudEngine,
  createGoogleFreeEngine,
  createMicrosoftFreeEngine,
  type BuiltinTranslatorFactory,
} from '@lite/engines';
import type { EngineConfig } from '../engine-catalog';

/** Service-worker only: engines hold keys and make the network calls (ADR-0001). */
export function createEngine(
  id: string,
  cfg: EngineConfig,
  builtin: BuiltinTranslatorFactory,
): Engine | undefined {
  switch (id) {
    case 'microsoft-free':
      return createMicrosoftFreeEngine();
    case 'google-free':
      return createGoogleFreeEngine({ client: cfg.general.googleFreeClient });
    case 'builtin':
      return createBuiltinEngine(builtin);
    case 'azure':
      return cfg.keys.azureKey
        ? createAzureEngine({ key: cfg.keys.azureKey, region: cfg.keys.azureRegion })
        : undefined;
    case 'google-cloud':
      return cfg.keys.googleCloudKey
        ? createGoogleCloudEngine({ key: cfg.keys.googleCloudKey })
        : undefined;
  }
  if (id.startsWith('ai:')) {
    const [providerId, ...rest] = id.slice(3).split('/');
    const model = rest.join('/');
    const provider = cfg.providers.find((p) => p.id === providerId);
    if (provider && provider.models.includes(model)) return createAiEngine(provider, model);
  }
  return undefined;
}
