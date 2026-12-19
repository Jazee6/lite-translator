import { EngineError, type Engine, type TranslateEvent, type TranslateRequest } from '@lite/core';
import { decodeEngineEntities, fetchJson } from './http.ts';
import { googleLang } from './lang-codes.ts';

export interface GoogleCloudOptions {
  key: string;
}

/** Official MT: Google Cloud Translation v2 (Basic) in HTML format. */
export function createGoogleCloudEngine(opts: GoogleCloudOptions): Engine {
  return {
    id: 'google-cloud',
    kind: 'official-mt',
    capabilities: {
      html: true,
      maxBatchItems: 100,
      maxBatchChars: 20_000,
      termList: false,
      placeholderEncoding: 'xml',
    },
    async *translate(req: TranslateRequest): AsyncIterable<TranslateEvent> {
      const body: Record<string, unknown> = {
        q: req.items.map((i) => i.text),
        target: googleLang(req.targetLang),
        format: 'html',
      };
      const source = googleLang(req.sourceLang);
      if (source !== 'auto') body.source = source;
      const data = await fetchJson<{ data?: { translations?: { translatedText: string }[] } }>(
        `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(opts.key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: req.signal,
        },
      );
      const list = data?.data?.translations;
      for (const [i, item] of req.items.entries()) {
        const text = list?.[i]?.translatedText;
        yield typeof text === 'string'
          ? {
              type: 'done',
              id: item.id,
              text: decodeEngineEntities(text),
            }
          : {
              type: 'error',
              id: item.id,
              error: new EngineError('bad-response', 'Missing translation'),
            };
      }
    },
  };
}
