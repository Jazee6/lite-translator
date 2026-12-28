import { EngineError, unescapeText, type EngineErrorCode } from '@lite/core';

export function codeForStatus(status: number): EngineErrorCode {
  if (status === 429) return 'rate-limited';
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 404 || status === 410 || status >= 500) return 'unavailable';
  if (status >= 400) return 'bad-request';
  return 'unknown';
}

export function toEngineError(e: unknown): EngineError {
  if (e instanceof EngineError) return e;
  if (e instanceof DOMException && e.name === 'AbortError')
    return new EngineError('aborted', 'Aborted');
  if (e instanceof DOMException && e.name === 'TimeoutError')
    return new EngineError('network', 'Request timed out');
  if (e instanceof TypeError) return new EngineError('network', e.message);
  return new EngineError('unknown', e instanceof Error ? e.message : String(e));
}

/**
 * HTML-mode MT returns entity-encoded text; decode only the entities the engine introduced.
 * A literal "<" from the source arrives as &lt; (our own escaping) and must stay escaped for
 * the placeholder decoder.
 */
export function decodeEngineEntities(html: string): string {
  return html.replace(/&(quot|#39|#x27|apos|nbsp);/g, (m) => unescapeText(m));
}

/** A stalled request would otherwise hold one of the engine's few concurrency slots forever. */
const REQUEST_TIMEOUT_MS = 15_000;

/** fetch + JSON with a timeout and status → EngineError mapping. */
export async function fetchJson<T>(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal });
  } catch (e) {
    throw toEngineError(e);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new EngineError(
      codeForStatus(res.status),
      `HTTP ${res.status} ${detail.slice(0, 200)}`,
      res.status,
    );
  }
  try {
    return (await res.json()) as T;
  } catch (e) {
    // Cancelled or timed out while the body was still arriving.
    if (e instanceof DOMException) throw toEngineError(e);
    throw new EngineError('bad-response', 'Response is not valid JSON');
  }
}

/** Run tasks with bounded concurrency, yielding results as they finish. */
export async function* mapConcurrent<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): AsyncGenerator<R> {
  const pending = new Map<number, Promise<{ key: number; value: R }>>();
  let next = 0;
  const launch = () => {
    const key = next;
    const item = items[next++] as T;
    pending.set(
      key,
      fn(item).then((value) => ({ key, value })),
    );
  };
  while (next < items.length && pending.size < limit) launch();
  while (pending.size) {
    const { key, value } = await Promise.race(pending.values());
    pending.delete(key);
    if (next < items.length) launch();
    yield value;
  }
}
