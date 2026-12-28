/**
 * Inline Formatting encoding: a Paragraph's inline structure is flattened into text with numbered
 * placeholders before it is sent to an Engine, then rebuilt from the translation.
 */
export type InlineInput<H> =
  | { type: 'text'; text: string }
  | { type: 'wrap'; name: string; handle: H; children: InlineInput<H>[] }
  | { type: 'atom'; name: string; handle: H };

export interface Slot<H> {
  index: number;
  kind: 'wrap' | 'atom';
  name: string;
  handle: H;
}

export type InlineOutput<H> =
  | { type: 'text'; text: string }
  | { type: 'wrap'; slot: Slot<H>; children: InlineOutput<H>[] }
  | { type: 'atom'; slot: Slot<H> };

export interface EncodedParagraph<H> {
  text: string;
  slots: Slot<H>[];
}

export type DecodeResult<H> =
  | { ok: true; nodes: InlineOutput<H>[] }
  /** Placeholders did not survive; nodes hold plain text plus any atoms that did appear. */
  | { ok: false; nodes: InlineOutput<H>[] };

const NBSP = String.fromCharCode(0xa0);
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const UNESCAPES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
  '&nbsp;': NBSP,
};

export function escapeText(text: string): string {
  return text.replace(/[&<>]/g, (c) => ESCAPES[c] ?? c);
}

export function unescapeText(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#x27);/g, (e) => UNESCAPES[e] ?? e);
}

function tagLetter(name: string): string {
  const c = name.toLowerCase().charAt(0);
  return /[a-z]/.test(c) ? c : 'x';
}

export function encodeInline<H>(nodes: InlineInput<H>[]): EncodedParagraph<H> {
  const slots: Slot<H>[] = [];
  const walk = (list: InlineInput<H>[]): string =>
    list
      .map((n) => {
        if (n.type === 'text') return escapeText(n.text);
        const slot: Slot<H> = {
          index: slots.length + 1,
          kind: n.type,
          name: n.name,
          handle: n.handle,
        };
        slots.push(slot);
        const tag = `${tagLetter(slot.name)}${slot.index}`;
        if (n.type === 'atom') return `<${tag}/>`;
        return `<${tag}>${walk(n.children)}</${tag}>`;
      })
      .join('');
  return { text: walk(nodes), slots };
}

type Token = { type: 'text'; text: string } | { type: 'open' | 'close' | 'atom'; index: number };

const TAG = /<\s*(\/)?\s*[a-z]\s*(\d+)\s*(\/)?\s*>/gi;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    const at = m.index ?? 0;
    if (at > last) tokens.push({ type: 'text', text: text.slice(last, at) });
    tokens.push({ type: m[1] ? 'close' : m[3] ? 'atom' : 'open', index: Number(m[2]) });
    last = at + m[0].length;
  }
  if (last < text.length) tokens.push({ type: 'text', text: text.slice(last) });
  return tokens;
}

function pushText<H>(list: InlineOutput<H>[], raw: string) {
  const text = unescapeText(raw);
  if (!text) return;
  const prev = list.at(-1);
  if (prev?.type === 'text') prev.text += text;
  else list.push({ type: 'text', text });
}

export function decodeInline<H>(translated: string, slots: Slot<H>[]): DecodeResult<H> {
  const byIndex = new Map(slots.map((s) => [s.index, s]));
  const tokens = tokenize(translated);

  const strict = (): InlineOutput<H>[] | null => {
    const root: InlineOutput<H>[] = [];
    const stack: { slot: Slot<H>; children: InlineOutput<H>[] }[] = [];
    const seen = new Set<number>();
    const current = () => stack.at(-1)?.children ?? root;
    for (const t of tokens) {
      if (t.type === 'text') {
        pushText(current(), t.text);
        continue;
      }
      const slot = byIndex.get(t.index);
      if (!slot) return null;
      if (t.type === 'atom') {
        if (slot.kind !== 'atom' || seen.has(slot.index)) return null;
        seen.add(slot.index);
        current().push({ type: 'atom', slot });
      } else if (t.type === 'open') {
        if (slot.kind !== 'wrap' || seen.has(slot.index)) return null;
        seen.add(slot.index);
        stack.push({ slot, children: [] });
      } else {
        const top = stack.pop();
        if (!top || top.slot.index !== slot.index) return null;
        current().push({ type: 'wrap', slot: top.slot, children: top.children });
      }
    }
    if (stack.length || seen.size !== slots.length) return null;
    return root;
  };

  const nodes = strict();
  if (nodes) return { ok: true, nodes };

  // Lenient fallback: drop wrap placeholders, keep each atom once where it appears.
  const flat: InlineOutput<H>[] = [];
  const used = new Set<number>();
  for (const t of tokens) {
    if (t.type === 'text') pushText(flat, t.text);
    else if (t.type === 'atom') {
      const slot = byIndex.get(t.index);
      if (slot?.kind === 'atom' && !used.has(slot.index)) {
        used.add(slot.index);
        flat.push({ type: 'atom', slot });
      }
    }
  }
  return { ok: false, nodes: flat };
}

/** Plain text of decoded nodes (atoms rendered by a caller-provided function). */
export function toPlainText<H>(
  nodes: InlineOutput<H>[],
  atomText: (s: Slot<H>) => string = () => '',
): string {
  return nodes
    .map((n) =>
      n.type === 'text'
        ? n.text
        : n.type === 'atom'
          ? atomText(n.slot)
          : toPlainText(n.children, atomText),
    )
    .join('');
}

/** Strip all placeholders from encoded text and unescape it. */
export function stripPlaceholders(text: string): string {
  return unescapeText(text.replace(TAG, ''));
}
