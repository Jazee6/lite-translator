export type EngineKind = 'builtin' | 'free-mt' | 'official-mt' | 'ai';

export interface EngineCapabilities {
  maxBatchItems: number;
  maxBatchChars: number;
  /** A longer item is translated in pieces; defaults to maxBatchChars. */
  maxItemChars?: number;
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
  /** The model stopped before the end (output limit, content filter). */
  | 'truncated'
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

  /**
   * Whether the next Free MT engine in the Fallback Order may succeed. Free MT has no key, so
   * 401/403 means blocked, and 400 may just be a language this one engine lacks.
   */
  get fallbackable(): boolean {
    return this.code !== 'aborted';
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
