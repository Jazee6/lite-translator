import { encodeInline, type EncodedParagraph, type InlineInput } from '@lite/core';

/** Elements never scanned for Paragraphs. */
const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'HEAD',
  'PRE',
  'CODE',
  'KBD',
  'SAMP',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'OPTION',
  'BUTTON',
  'SVG',
  'MATH',
  'CANVAS',
  'IFRAME',
  'VIDEO',
  'AUDIO',
  'OBJECT',
  'EMBED',
  'IMG',
  'PICTURE',
]);

const INLINE_TAGS = new Set([
  'A',
  'ABBR',
  'B',
  'BDI',
  'BDO',
  'BIG',
  'BR',
  'CITE',
  'CODE',
  'DATA',
  'DEL',
  'DFN',
  'EM',
  'FONT',
  'I',
  'IMG',
  'INS',
  'KBD',
  'LABEL',
  'MARK',
  'Q',
  'RUBY',
  'S',
  'SAMP',
  'SMALL',
  'SPAN',
  'STRIKE',
  'STRONG',
  'SUB',
  'SUP',
  'TIME',
  'TT',
  'U',
  'VAR',
  'WBR',
  'SVG',
  'MATH',
  'PICTURE',
]);

/** Inline elements kept verbatim (not translated) inside a Paragraph. */
const ATOM_TAGS = new Set([
  'CODE',
  'KBD',
  'SAMP',
  'VAR',
  'IMG',
  'BR',
  'WBR',
  'SVG',
  'MATH',
  'RUBY',
  'PICTURE',
  'INPUT',
  'BUTTON',
  'SELECT',
  'TEXTAREA',
]);

export const OWN_TAG = 'LT-TRANSLATION';
const LETTER = /\p{L}/u;

export interface ParagraphCandidate {
  host: Element;
  nodes: Node[];
  anonymous: boolean;
}

function isOwn(node: Node): boolean {
  return node.nodeType === Node.ELEMENT_NODE && (node as Element).tagName === OWN_TAG;
}

function isOptedOut(el: Element): boolean {
  return (
    el.getAttribute('translate') === 'no' ||
    el.classList.contains('notranslate') ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
}

export function shouldSkipBlock(el: Element): boolean {
  return (
    SKIP_TAGS.has(el.tagName.toUpperCase()) ||
    isOwn(el) ||
    isOptedOut(el) ||
    el.hasAttribute('data-lt-p')
  );
}

/** Screen-reader-only text (`sr-only` and the like): out of flow, clipped to at most 1px. */
function isVisuallyHidden(el: HTMLElement): boolean {
  const s = getComputedStyle(el);
  if (s.position !== 'absolute' && s.position !== 'fixed') return false;
  const clipped =
    s.overflow.includes('hidden') ||
    s.overflow.includes('clip') ||
    s.clip !== 'auto' ||
    s.clipPath !== 'none';
  if (!clipped) return false;
  const r = el.getBoundingClientRect();
  return r.width <= 1 && r.height <= 1;
}

/** Not shown on screen (a closed popover tooltip, sr-only text); its text is not page content. */
function isHidden(el: Element): boolean {
  if (!(el instanceof HTMLElement) || el === document.body) return false;
  return !el.checkVisibility() || isVisuallyHidden(el);
}

/** Atoms that draw something instead of text, shown in the translation only once it replaces the original. */
const VISUAL_TAGS = new Set(['IMG', 'SVG', 'PICTURE', 'VIDEO', 'CANVAS']);

/** A logo, an icon or an icon-only link: cloning it beside the original would show it twice. */
export function isVisualAtom(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (VISUAL_TAGS.has(tag)) return true;
  if (tag === 'BR' || tag === 'WBR') return false;
  return !textOf(el).trim();
}

function isAtom(el: Element): boolean {
  return ATOM_TAGS.has(el.tagName.toUpperCase()) || isOptedOut(el) || isHidden(el);
}

export class Scanner {
  private readonly inlineCache = new WeakMap<Element, boolean>();
  /** Nodes already part of a Paragraph (anonymous runs are tracked here). */
  readonly claimed = new WeakSet<Node>();

  private isInline(el: Element): boolean {
    const tag = el.tagName.toUpperCase();
    if (INLINE_TAGS.has(tag)) return true;
    if (tag.includes('-')) return getComputedStyle(el).display.startsWith('inline');
    return false;
  }

  /** Inline element whose whole subtree is inline. */
  isInlineDeep(el: Element): boolean {
    const cached = this.inlineCache.get(el);
    if (cached !== undefined) return cached;
    let ok = this.isInline(el);
    if (ok && !isAtom(el)) {
      for (const child of el.children) {
        if (!this.isInlineDeep(child)) {
          ok = false;
          break;
        }
      }
    }
    this.inlineCache.set(el, ok);
    return ok;
  }

  scan(root: Element, out: ParagraphCandidate[] = []): ParagraphCandidate[] {
    if (shouldSkipBlock(root)) return out;
    if (isHidden(root)) return out;
    const children = [...root.childNodes];
    const hasBlock = children.some(
      (n) => n.nodeType === Node.ELEMENT_NODE && !this.isInlineDeep(n as Element),
    );
    if (!hasBlock) {
      if (hasText(children))
        out.push({ host: root, nodes: children.filter((n) => !isOwn(n)), anonymous: false });
      return out;
    }
    let run: Node[] = [];
    const flush = () => {
      if (hasText(run) && !run.some((n) => this.claimed.has(n)))
        out.push({ host: root, nodes: run, anonymous: true });
      run = [];
    };
    for (const n of children) {
      if (isOwn(n)) {
        flush();
      } else if (n.nodeType === Node.ELEMENT_NODE && !this.isInlineDeep(n as Element)) {
        flush();
        this.scan(n as Element, out);
      } else if (n.nodeType === Node.TEXT_NODE || n.nodeType === Node.ELEMENT_NODE) {
        run.push(n);
      }
    }
    flush();
    return out;
  }
}

/** Meaningful text: at least 2 characters and one letter, ignoring atoms. */
function hasText(nodes: Node[]): boolean {
  let text = '';
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) text += n.nodeValue ?? '';
    else if (n.nodeType === Node.ELEMENT_NODE && !isAtom(n as Element) && !isOwn(n))
      n.childNodes.forEach(walk);
  };
  nodes.forEach(walk);
  const trimmed = text.trim();
  return trimmed.length >= 2 && LETTER.test(trimmed);
}

function textOf(n: Node): string {
  return n.textContent ?? '';
}

/** Inline structure of a Paragraph, with whitespace collapsed and outer whitespace trimmed. */
export function toInline(nodes: Node[]): InlineInput<Node>[] {
  const walk = (list: Node[]): InlineInput<Node>[] => {
    const out: InlineInput<Node>[] = [];
    for (const n of list) {
      if (n.nodeType === Node.TEXT_NODE) {
        const text = (n.nodeValue ?? '').replace(/\s+/g, ' ');
        if (text) out.push({ type: 'text', text });
      } else if (n.nodeType === Node.ELEMENT_NODE && !isOwn(n)) {
        const el = n as Element;
        // Not shown on the page; a clone would lose what hides it (an id-scoped rule, say).
        if (isHidden(el)) continue;
        if (isAtom(el) || !textOf(el).trim())
          out.push({ type: 'atom', name: el.tagName.toLowerCase(), handle: el });
        else
          out.push({
            type: 'wrap',
            name: el.tagName.toLowerCase(),
            handle: el,
            children: walk([...el.childNodes]),
          });
      }
    }
    return out;
  };
  const result = walk(nodes);
  const first = result[0];
  if (first?.type === 'text') first.text = first.text.trimStart();
  const last = result.at(-1);
  if (last?.type === 'text') last.text = last.text.trimEnd();
  return result.filter((n) => n.type !== 'text' || n.text);
}

export function encodeParagraph(nodes: Node[]): EncodedParagraph<Node> {
  return encodeInline(toInline(nodes), 'xml');
}

export function plainText(nodes: Node[]): string {
  return nodes.map(textOf).join('').replace(/\s+/g, ' ').trim();
}
