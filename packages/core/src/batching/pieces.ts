import type { TranslateEvent, TranslateItem } from '../types/engine.ts';

/** Placeholder tag, entity, sentence end or whitespace, in encoded text. */
const CUT =
  /<(\/?)[a-z]\d+(\/?)>|&[#\w]{1,6};|([.!?]["'”’)]*\s+|[。！？…]["'”’」』）]*\s*)|(\s+)/gi;

const depthChange = (tag: RegExpMatchArray) => (tag[1] ? -1 : tag[2] ? 0 : 1);

/**
 * Split encoded text into pieces of at most `max` characters: after a sentence outside any
 * placeholder if possible, else after any sentence, else at a space, never inside a tag or entity.
 */
export function splitLongText(text: string, max: number): string[] {
  const pieces: string[] = [];
  let rest = text;
  let depth = 0;
  while (rest.length > max) {
    let space = 0;
    let sentence = 0;
    let outside = 0;
    let open = depth;
    for (const m of rest.matchAll(CUT)) {
      const end = m.index + m[0].length;
      if (end > max) break;
      if (m[0].startsWith('<')) open += depthChange(m);
      else if (m[3] && open > 0) sentence = end;
      else if (m[3]) outside = end;
      else if (m[4]) space = end;
    }
    // A cut in the first half would only make needless small pieces.
    const cut =
      [outside, sentence, space].find((c) => c >= max / 2) ??
      (Math.max(outside, sentence, space) || hardCut(rest, max));
    const piece = rest.slice(0, cut);
    for (const m of piece.matchAll(CUT)) if (m[0].startsWith('<')) depth += depthChange(m);
    pieces.push(piece);
    rest = rest.slice(cut);
  }
  if (rest || !pieces.length) pieces.push(rest);
  return pieces;
}

function hardCut(text: string, max: number): number {
  const partial = /(?:<[^<>]*|&[#\w]{0,6}|\p{Surrogate})$/u.exec(text.slice(0, max));
  return partial?.index || max;
}

/** Scripts and full-width punctuation written without a space between sentences. */
const NO_SPACE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\u{3000}-\u{303F}\u{FF00}-\u{FFEF}]$/u;

function joinTranslated(a: string, b: string): string {
  if (!a || !b) return a + b;
  const left = a.trimEnd();
  return left + (NO_SPACE.test(left.replace(/<[^<>]*>$/, '')) ? '' : ' ') + b.trimStart();
}

interface Split {
  /** Finished translation of each piece. */
  done: (string | undefined)[];
  /** Streamed text of pieces after the head, held back until their turn. */
  held: string[];
  head: number;
  failed: boolean;
}

/**
 * Lets Engines work on pieces of over-long items while callers see whole items: feed it the
 * events of `units` and it returns the events of the original items.
 */
export class PieceAssembler {
  readonly units: TranslateItem[] = [];
  private readonly splits = new Map<string, Split>();
  private readonly pieces = new Map<string, { id: string; index: number }>();

  constructor(items: TranslateItem[], maxItemChars: number) {
    for (const item of items) {
      const texts = splitLongText(item.text, maxItemChars);
      if (texts.length === 1) {
        this.units.push(item);
        continue;
      }
      this.splits.set(item.id, {
        done: texts.map(() => undefined),
        held: texts.map(() => ''),
        head: 0,
        failed: false,
      });
      for (const [index, text] of texts.entries()) {
        const id = `${item.id}#${index}`;
        this.pieces.set(id, { id: item.id, index });
        this.units.push({ id, text });
      }
    }
  }

  accept(ev: TranslateEvent): TranslateEvent[] {
    const piece = this.pieces.get(ev.id);
    const split = piece && this.splits.get(piece.id);
    if (!piece || !split) return [ev];
    if (split.failed) return [];
    const { id, index } = piece;
    if (ev.type === 'error') {
      split.failed = true;
      return [{ type: 'error', id, error: ev.error }];
    }
    if (ev.type === 'delta') {
      if (index === split.head) return [{ type: 'delta', id, text: ev.text }];
      split.held[index] += ev.text;
      return [];
    }
    split.done[index] = ev.text;
    const out: TranslateEvent[] = [];
    while (split.head < split.done.length && split.done[split.head] !== undefined) {
      split.head++;
      const held = split.held[split.head];
      if (held) out.push({ type: 'delta', id, text: ' ' + held });
    }
    if (split.head < split.done.length) return out;
    const text = split.done.reduce<string>((a, b) => joinTranslated(a, b ?? ''), '');
    return [{ type: 'done', id, text }];
  }
}
