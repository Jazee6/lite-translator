import { EngineError, type Engine, type TranslateEvent, type TranslateRequest } from '@lite/core';
import { decodeEngineEntities, fetchJson } from './http.ts';
import { microsoftLang } from './lang-codes.ts';

const ENDPOINT = 'https://api.cognitive.microsofttranslator.com';

export interface AzureOptions {
  key: string;
  region?: string;
}

/** Official MT: Azure AI Translator v3 in HTML mode (placeholder tags pass through as unknown tags). */
export function createAzureEngine(opts: AzureOptions): Engine {
  return {
    id: 'azure',
    kind: 'official-mt',
    capabilities: {
      html: true,
      maxBatchItems: 100,
      maxBatchChars: 20_000,
      termList: false,
      placeholderEncoding: 'xml',
    },
    async *translate(req: TranslateRequest): AsyncIterable<TranslateEvent> {
      const params = new URLSearchParams({
        'api-version': '3.0',
        to: microsoftLang(req.targetLang),
        textType: 'html',
      });
      const from = microsoftLang(req.sourceLang);
      if (from) params.set('from', from);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Ocp-Apim-Subscription-Key': opts.key,
      };
      if (opts.region) headers['Ocp-Apim-Subscription-Region'] = opts.region;
      const data = await fetchJson<{ translations?: { text: string }[] }[]>(
        `${ENDPOINT}/translate?${params}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(req.items.map((i) => ({ Text: i.text }))),
          signal: req.signal,
        },
      );
      for (const [i, item] of req.items.entries()) {
        const text = data?.[i]?.translations?.[0]?.text;
        yield typeof text === 'string'
          ? { type: 'done', id: item.id, text: decodeEngineEntities(text) }
          : {
              type: 'error',
              id: item.id,
              error: new EngineError('bad-response', 'Missing translation'),
            };
      }
    },
  };
}
