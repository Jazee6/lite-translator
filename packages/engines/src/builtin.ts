import { EngineError, type Engine, type TranslateEvent, type TranslateRequest } from '@lite/core';
import { toEngineError } from './http.ts';
import { builtinLang } from './lang-codes.ts';

/** Minimal surface of the Chrome Translator API instance this engine needs. */
export interface BuiltinTranslator {
  translate(text: string, opts?: { signal?: AbortSignal }): Promise<string>;
}

/** Injected by the platform layer (offscreen document or service worker). */
export type BuiltinTranslatorFactory = (
  source: string,
  target: string,
) => Promise<BuiltinTranslator>;

/** Built-in Engine: on-device Chrome Translator API. Requests run serially per instance. */
export function createBuiltinEngine(factory: BuiltinTranslatorFactory): Engine {
  return {
    id: 'builtin',
    kind: 'builtin',
    capabilities: {
      html: false,
      maxBatchItems: 10,
      maxBatchChars: 4_000,
      termList: false,
      placeholderEncoding: 'xml',
    },
    async *translate(req: TranslateRequest): AsyncIterable<TranslateEvent> {
      const source = builtinLang(req.sourceLang);
      const target = builtinLang(req.targetLang);
      if (!source || !target)
        throw new EngineError('bad-request', 'Built-in engine needs a known source language');
      const translator = await factory(source, target).catch((e: unknown) => {
        throw toEngineError(e);
      });
      for (const item of req.items) {
        // The offscreen proxy cannot cancel an in-flight request, so stop between items.
        if (req.signal.aborted) throw new EngineError('aborted', 'Aborted');
        try {
          yield {
            type: 'done',
            id: item.id,
            text: await translator.translate(item.text, { signal: req.signal }),
          };
        } catch (e) {
          const err = toEngineError(e);
          if (err.code === 'aborted') throw err;
          yield { type: 'error', id: item.id, error: err };
        }
      }
    },
  };
}
