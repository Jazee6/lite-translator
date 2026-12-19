import type { PlaceholderEncoding } from '../paragraph/inline.ts';

export type EngineKind = 'builtin' | 'free-mt' | 'official-mt' | 'ai';

export interface EngineCapabilities {
  /** Engine accepts HTML input, so placeholder tags survive as unknown tags. */
  html: boolean;
  maxBatchItems: number;
  maxBatchChars: number;
  /** Whether the engine applies the user's Term List (v0.1: AI engines only). */
  termList: boolean;
  placeholderEncoding: PlaceholderEncoding;
}

export interface PageContext {
  title?: string;
  siteName?: string;
  summary?: string;
}

export interface TermEntry {
  source: string;
  target: string;
}

export interface TranslateItem {
  id: string;
  /** Text with inline placeholders already encoded. */
  text: string;
}

export interface TranslateRequest {
  items: TranslateItem[];
  sourceLang?: string;
  targetLang: string;
  pageContext?: PageContext;
  terms?: TermEntry[];
  customPrompt?: string;
  signal: AbortSignal;
}

export type EngineErrorCode =
  | 'rate-limited'
  | 'unauthorized'
  | 'bad-request'
  | 'unavailable'
  | 'network'
  | 'bad-response'
  | 'aborted'
  | 'unknown';

export class EngineError extends Error {
  constructor(
    readonly code: EngineErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'EngineError';
  }

  /** Errors that justify switching to the next Free MT engine in the Fallback Order. */
  get fallbackable(): boolean {
    return (
      this.code === 'rate-limited' ||
      this.code === 'unavailable' ||
      this.code === 'network' ||
      this.code === 'bad-response'
    );
  }
}

export type TranslateEvent =
  | { type: 'delta'; id: string; text: string }
  | { type: 'done'; id: string; text: string }
  | { type: 'error'; id: string; error: EngineError };

export interface Engine {
  id: string;
  kind: EngineKind;
  capabilities: EngineCapabilities;
  translate(req: TranslateRequest): AsyncIterable<TranslateEvent>;
}
