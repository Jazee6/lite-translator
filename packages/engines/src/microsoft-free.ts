import {
  EngineError,
  unescapeText,
  type Engine,
  type TranslateEvent,
  type TranslateRequest,
} from '@lite/core';
import { fetchJson } from './http.ts';
import { microsoftLang } from './lang-codes.ts';

const ENDPOINT = 'https://edge.microsoft.com/translate/translatetext';

interface MsResponseItem {
  translations?: { text: string }[];
}

/**
 * Free MT via the Edge browser endpoint (no key). Plain text only; the response comes back
 * HTML-escaped, so it is unescaped once before placeholder decoding.
 */
export function createMicrosoftFreeEngine(): Engine {
  return {
    id: 'microsoft-free',
    kind: 'free-mt',
    capabilities: {
      html: false,
      maxBatchItems: 100,
      maxBatchChars: 20_000,
      termList: false,
      placeholderEncoding: 'xml',
    },
    async *translate(req: TranslateRequest): AsyncIterable<TranslateEvent> {
      const url = `${ENDPOINT}?from=${encodeURIComponent(microsoftLang(req.sourceLang))}&to=${encodeURIComponent(microsoftLang(req.targetLang))}&isEnterpriseClient=false`;
      const data = await fetchJson<MsResponseItem[]>(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.items.map((i) => i.text)),
        signal: req.signal,
      });
      if (!Array.isArray(data) || data.length !== req.items.length) {
        throw new EngineError('bad-response', 'Unexpected response shape');
      }
      for (const [i, item] of req.items.entries()) {
        const text = data[i]?.translations?.[0]?.text;
        if (typeof text !== 'string') {
          yield {
            type: 'error',
            id: item.id,
            error: new EngineError('bad-response', 'Missing translation'),
          };
        } else {
          yield { type: 'done', id: item.id, text: unescapeText(text) };
        }
      }
    },
  };
}
