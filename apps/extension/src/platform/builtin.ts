import { browser } from '#imports';
import { EngineError } from '@lite/core';
import type { BuiltinTranslator, BuiltinTranslatorFactory } from '@lite/engines';

/** Minimal typing of the Chrome Translator API (Chrome 138+). */
export interface TranslatorStatic {
  availability(o: {
    sourceLanguage: string;
    targetLanguage: string;
  }): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create(o: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: EventTarget) => void;
    signal?: AbortSignal;
  }): Promise<BuiltinTranslator & { destroy(): void }>;
}

export function getTranslatorApi(): TranslatorStatic | undefined {
  return (globalThis as { Translator?: TranslatorStatic }).Translator;
}

export const NEEDS_DOWNLOAD = 'builtin-needs-download';

export interface OffscreenRequest {
  lt: 'offscreen-translate';
  source: string;
  target: string;
  text: string;
}
export type OffscreenResponse = { text: string } | { error: string; code?: string };

const OFFSCREEN_URL = 'offscreen.html';
let creating: Promise<void> | undefined;

async function ensureOffscreen() {
  const contexts = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length) return;
  creating ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      reasons: ['WORKERS'],
      justification: 'Hosts the on-device Translator API, which is unavailable in service workers.',
    })
    .finally(() => {
      creating = undefined;
    });
  await creating;
}

/** One instance per language pair, like the offscreen document: creating one is expensive. */
const workerInstances = new Map<string, BuiltinTranslator>();

/**
 * Built-in Engine factory used by the service worker: use the Translator API in the worker
 * when it is exposed and the pair is ready (seen on Chromium 161), otherwise proxy to the
 * offscreen document (architecture.md §6.5).
 */
export const serviceWorkerBuiltinFactory: BuiltinTranslatorFactory = async (source, target) => {
  const key = `${source}>${target}`;
  const cached = workerInstances.get(key);
  if (cached) return cached;
  const api = getTranslatorApi();
  if (api) {
    try {
      if (
        (await api.availability({ sourceLanguage: source, targetLanguage: target })) === 'available'
      ) {
        const inst = await api.create({ sourceLanguage: source, targetLanguage: target });
        workerInstances.set(key, inst);
        return inst;
      }
    } catch {
      // fall through to offscreen
    }
  }
  await ensureOffscreen();
  return {
    async translate(text) {
      const res = (await browser.runtime.sendMessage({
        lt: 'offscreen-translate',
        source,
        target,
        text,
      } satisfies OffscreenRequest)) as OffscreenResponse | undefined;
      if (!res) throw new EngineError('unavailable', 'Offscreen document did not respond');
      if ('error' in res) {
        throw new EngineError(
          'unavailable',
          res.code === NEEDS_DOWNLOAD ? NEEDS_DOWNLOAD : res.error,
        );
      }
      return res.text;
    },
  };
};
