import { EngineError, type Engine, type TranslateEvent, type TranslateRequest } from '@lite/core';
import { fetchJson, mapConcurrent, toEngineError } from './http.ts';
import { googleLang } from './lang-codes.ts';

export interface GoogleFreeOptions {
  /** translate_a/single client id; 'gtx' answers 429 in some regions, so 'at' is the default. */
  client?: string;
}

/** Parallel requests per batch (one request per item). */
const CONCURRENCY = 4;

type GoogleResponse = [Array<[string, ...unknown[]]> | null, ...unknown[]];

/** Free MT via the public translate_a/single endpoint (no key, plain text, one request per item). */
export function createGoogleFreeEngine(opts: GoogleFreeOptions = {}): Engine {
  const client = opts.client ?? 'at';
  return {
    id: 'google-free',
    kind: 'free-mt',
    capabilities: {
      maxBatchItems: 20,
      maxBatchChars: 5_000,
    },
    async *translate(req: TranslateRequest): AsyncIterable<TranslateEvent> {
      const one = async (item: { id: string; text: string }): Promise<TranslateEvent> => {
        try {
          const params = new URLSearchParams({
            client,
            sl: googleLang(req.sourceLang),
            tl: googleLang(req.targetLang),
            dt: 't',
          });
          const data = await fetchJson<GoogleResponse>(
            `https://translate.googleapis.com/translate_a/single?${params}`,
            // The text goes in the body: percent-encoded CJK soon exceeds the URL length limit.
            {
              method: 'POST',
              body: new URLSearchParams({ q: item.text }),
              signal: req.signal,
            },
          );
          const segments = data?.[0];
          if (!Array.isArray(segments))
            throw new EngineError('bad-response', 'Unexpected response shape');
          return {
            type: 'done',
            id: item.id,
            text: segments.map((s) => (typeof s?.[0] === 'string' ? s[0] : '')).join(''),
          };
        } catch (e) {
          return { type: 'error', id: item.id, error: toEngineError(e) };
        }
      };
      yield* mapConcurrent(req.items, CONCURRENCY, one);
    },
  };
}
