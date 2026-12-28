/**
 * Numbered paragraph tag protocol for streamed AI batch translation (ADR-0003).
 *   request:  <p i="1">…</p>\n<p i="2">…</p>
 *   response: same shape; each closed </p> is emitted as soon as it arrives.
 */
import type { TranslateItem } from '../types/engine.ts';

export interface SerializedBatch {
  text: string;
  /** Protocol index (1-based) → item id. */
  ids: Map<number, string>;
}

export function serializeBatch(items: TranslateItem[]): SerializedBatch {
  const ids = new Map<number, string>();
  const text = items
    .map((item, i) => {
      ids.set(i + 1, item.id);
      return `<p i="${i + 1}">${item.text}</p>`;
    })
    .join('\n');
  return { text, ids };
}

export interface ParsedParagraph {
  id: string;
  text: string;
}

const OPEN = /<p\s+i\s*=\s*["']?(\d+)["']?\s*>/i;
const CLOSE = /<\/p\s*>/i;
/** Longest possible prefix of an opening tag we may need to keep between chunks. */
const KEEP_TAIL = 24;

export class TagStreamParser {
  private buffer = '';
  private readonly emitted = new Set<string>();

  constructor(private readonly ids: Map<number, string>) {}

  /** Feed a chunk; returns paragraphs completed by this chunk. */
  push(chunk: string): ParsedParagraph[] {
    this.buffer += chunk;
    const out: ParsedParagraph[] = [];
    for (;;) {
      const open = OPEN.exec(this.buffer);
      if (!open) {
        // Drop preamble but keep a tail that may contain a partial opening tag.
        if (this.buffer.length > KEEP_TAIL) this.buffer = this.buffer.slice(-KEEP_TAIL);
        break;
      }
      const start = open.index + open[0].length;
      const rest = this.buffer.slice(start);
      const close = CLOSE.exec(rest);
      const nextOpen = OPEN.exec(rest);
      if (nextOpen && (!close || nextOpen.index < close.index)) {
        // Unclosed paragraph followed by a new one: treat the new opening as the boundary.
        this.emit(Number(open[1]), rest.slice(0, nextOpen.index), out);
        this.buffer = rest.slice(nextOpen.index);
        continue;
      }
      if (!close) {
        this.buffer = this.buffer.slice(open.index);
        break;
      }
      this.emit(Number(open[1]), rest.slice(0, close.index), out);
      this.buffer = rest.slice(close.index + close[0].length);
    }
    return out;
  }

  /**
   * Flush at end of stream; returns trailing paragraph (if unclosed) and the ids still missing.
   * When the stream was cut off (`complete` false) the trailing paragraph is partial: it is missing.
   */
  end(complete = true): { paragraphs: ParsedParagraph[]; missing: string[] } {
    const paragraphs: ParsedParagraph[] = [];
    const open = complete ? OPEN.exec(this.buffer) : null;
    if (open) {
      const body = this.buffer
        .slice(open.index + open[0].length)
        .replace(/\s*(```)?\s*$/, '')
        // A stream cut off mid closing tag leaves "<", "</" or "</p" behind.
        .replace(/<(\/p?)?$/i, '');
      if (body.trim()) this.emit(Number(open[1]), body, paragraphs);
    }
    this.buffer = '';
    const missing = [...this.ids.values()].filter((id) => !this.emitted.has(id));
    return { paragraphs, missing };
  }

  private emit(index: number, body: string, out: ParsedParagraph[]) {
    const id = this.ids.get(index);
    if (!id || this.emitted.has(id)) return;
    const text = body.trim();
    if (!text) return;
    this.emitted.add(id);
    out.push({ id, text });
  }
}
