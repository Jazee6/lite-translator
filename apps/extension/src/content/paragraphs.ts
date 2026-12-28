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
export const LETTER = /\p{L}/u;

export interface ParagraphCandidate {
  host: Element;
  nodes: Node[];
  anonymous: boolean;
  /** Set off from its neighbours by a blank line (`<br><br>`) rather than by a block of its own. */
  lineBreak: boolean;
}

export interface ScanResult {
  paragraphs: ParagraphCandidate[];
  /** Elements with text that are not rendered yet (a closed tab or accordion): scan them once shown. */
  hidden: Element[];
}

/**
 * Style lookups repeat for every ancestor of a node, yet cannot change within one synchronous
 * pass over the page, so a pass remembers them.
 */
let pass: { hidden: Map<Element, boolean>; inline: Map<Element, boolean> } | undefined;
export function stylePass<T>(fn: () => T): T {
  if (pass) return fn();
  pass = { hidden: new Map(), inline: new Map() };
  try {
    return fn();
  } finally {
    pass = undefined;
  }
}

/** Text or element, as opposed to a comment. */
export const isContent = (node: Node) =>
  node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE;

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

/** A component that draws in its shadow root (GitHub's `<relative-time>`): its own text never shows. */
function drawsItself(el: Element): boolean {
  return !!el.shadowRoot && !el.shadowRoot.querySelector('slot');
}

function shouldSkipBlock(el: Element): boolean {
  return SKIP_TAGS.has(el.tagName.toUpperCase()) || isOwn(el) || isOptedOut(el) || drawsItself(el);
}

/** Inside something a scan from the top would never have entered: code, an opted-out element… */
export function isExcluded(el: Element): boolean {
  for (let e: Element | null = el; e; e = e === document.body ? null : e.parentElement)
    if (
      shouldSkipBlock(e) ||
      ATOM_TAGS.has(e.tagName.toUpperCase()) ||
      (e instanceof HTMLElement && isVisuallyHidden(e))
    )
      return true;
  return false;
}

/** Where to scan for a changed element: an inline element belongs to the text around it. */
export function scanRoot(el: Element): Element {
  let root = el;
  while (
    root !== document.body &&
    root.parentElement &&
    INLINE_TAGS.has(root.tagName.toUpperCase())
  )
    root = root.parentElement;
  return root;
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
  let hidden = pass?.hidden.get(el);
  if (hidden === undefined) {
    hidden = computeHidden(el);
    pass?.hidden.set(el, hidden);
  }
  return hidden;
}

function computeHidden(el: Element): boolean {
  if (!(el instanceof HTMLElement) || el === document.body) return false;
  // `display: contents` draws no box of its own, so checkVisibility() is false even though its
  // children show; they are checked one by one instead.
  if (getComputedStyle(el).display === 'contents') return false;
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
  return (
    ATOM_TAGS.has(el.tagName.toUpperCase()) || isOptedOut(el) || drawsItself(el) || isHidden(el)
  );
}

/** Flex and grid lay out each child as its own box, so siblings there are not one sentence. */
function isFlowContainer(el: Element): boolean {
  return /(^|-)(flex|grid)$/.test(getComputedStyle(el).display);
}

/** An inline-level tag laid out as a flex or grid item: its translation reads best on the same line. */
export function isInlineFlexItem(el: Element): boolean {
  const parent = el.parentElement;
  return !!parent && INLINE_TAGS.has(el.tagName.toUpperCase()) && isFlowContainer(parent);
}

function isInline(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (INLINE_TAGS.has(tag)) return true;
  if (tag.includes('-')) return getComputedStyle(el).display.startsWith('inline');
  return false;
}

/** Inline element whose whole subtree is one piece of running text. */
function isInlineDeep(el: Element): boolean {
  const cached = pass?.inline.get(el);
  if (cached !== undefined) return cached;
  const ok =
    isInline(el) &&
    (isAtom(el) ||
      ([...el.children].every(isInlineDeep) && textRuns([...el.childNodes]).length < 2));
  pass?.inline.set(el, ok);
  return ok;
}

export class Scanner {
  /** `isClaimed`: the node already is, or belongs to, a Paragraph. */
  constructor(private readonly isClaimed: (node: Node) => boolean) {}

  scan(root: Element): ScanResult {
    const out: ScanResult = { paragraphs: [], hidden: [] };
    stylePass(() => this.visit(root, out));
    return out;
  }

  private visit(root: Element, out: ScanResult): void {
    if (shouldSkipBlock(root) || this.isClaimed(root)) return;
    if (isHidden(root)) return defer(root, out);
    const children = [...root.childNodes];
    const items = isFlowContainer(root) ? textItems(children) : [];
    // A flex row around one label (an icon plus text, say): the label hosts the translation, so it
    // stays on the label's line instead of becoming a squeezed flex item of its own.
    const only = items.length === 1 ? items[0] : undefined;
    if (only?.nodeType === Node.ELEMENT_NODE) {
      for (const n of children) if (n !== only) deferHidden(n, out);
      return this.visit(only as Element, out);
    }
    const split = items.length > 1;
    const whole =
      !split &&
      !children.some(
        (n) =>
          this.isClaimed(n) ||
          (n.nodeType === Node.ELEMENT_NODE && !isOwn(n) && !isInlineDeep(n as Element)),
      ) &&
      textRuns(children).length < 2;
    if (whole) {
      if (hasText(children))
        out.paragraphs.push({
          host: root,
          nodes: children.filter((n) => isContent(n) && !isOwn(n)),
          anonymous: false,
          lineBreak: false,
        });
      else for (const n of children) deferHidden(n, out);
      return;
    }
    let run: Node[] = [];
    const flush = () => {
      const runs = textRuns(run);
      for (const { nodes, lineBreak } of runs)
        out.paragraphs.push({ host: root, nodes, anonymous: true, lineBreak });
      if (!runs.length) for (const n of run) deferHidden(n, out);
      run = [];
    };
    for (const n of children) {
      if (isOwn(n) || this.isClaimed(n)) {
        flush();
      } else if (n.nodeType === Node.ELEMENT_NODE && (split || !isInlineDeep(n as Element))) {
        flush();
        if (!ATOM_TAGS.has((n as Element).tagName.toUpperCase())) this.visit(n as Element, out);
      } else if (isContent(n)) {
        run.push(n);
      }
    }
    flush();
  }
}

/** Remember an unrendered element; screen-reader-only text is rendered and never becomes visible. */
function defer(el: Element, out: ScanResult) {
  if (!el.checkVisibility() && LETTER.test(textOf(el))) out.hidden.push(el);
}

function deferHidden(n: Node, out: ScanResult) {
  if (n.nodeType !== Node.ELEMENT_NODE) return;
  const el = n as Element;
  if (!shouldSkipBlock(el) && !ATOM_TAGS.has(el.tagName.toUpperCase()) && isHidden(el))
    defer(el, out);
}

/** Runs of text separated by blank lines: two or more `<br>` with nothing in between. */
function textRuns(nodes: Node[]): { nodes: Node[]; lineBreak: boolean }[] {
  const runs: { nodes: Node[]; lineBreak: boolean }[] = [];
  let run: Node[] = [];
  let gap: Node[] = [];
  let breaks = 0;
  let after = false;
  const end = () => {
    if (hasText(run)) runs.push({ nodes: run, lineBreak: after || breaks >= 2 });
    after = breaks >= 2;
    run = [];
  };
  for (const n of nodes) {
    const br = n.nodeType === Node.ELEMENT_NODE && (n as Element).tagName === 'BR';
    if (br || !isContent(n) || (n.nodeType === Node.TEXT_NODE && !textOf(n).trim())) {
      gap.push(n);
      if (br) breaks++;
      continue;
    }
    if (breaks >= 2) end();
    else if (run.length) run.push(...gap);
    run.push(n);
    gap = [];
    breaks = 0;
  }
  end();
  return runs;
}

/** Flex or grid items that carry text: each element child, and the first text node of each run. */
function textItems(children: Node[]): Node[] {
  const items: Node[] = [];
  let text: Node[] = [];
  const endRun = () => {
    if (hasText(text)) items.push(text[0]!);
    text = [];
  };
  for (const n of children) {
    if (n.nodeType === Node.TEXT_NODE) text.push(n);
    else if (n.nodeType === Node.ELEMENT_NODE && !isOwn(n)) {
      endRun();
      if (hasText([n])) items.push(n);
    }
  }
  endRun();
  return items;
}

/** Meaningful text: at least 2 characters and one letter, ignoring atoms. */
function hasText(nodes: Iterable<Node>): boolean {
  let text = '';
  // Stops at the first evidence: this runs again for every nested flex container.
  const walk = (list: Iterable<Node>): boolean => {
    for (const n of list) {
      if (n.nodeType === Node.TEXT_NODE) {
        text = (text + (n.nodeValue ?? '')).trimStart();
        if (text.trimEnd().length >= 2 && LETTER.test(text)) return true;
      } else if (n.nodeType === Node.ELEMENT_NODE && !isOwn(n) && !isAtom(n as Element)) {
        if (walk(n.childNodes)) return true;
      }
    }
    return false;
  };
  return walk(nodes);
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
  return encodeInline(toInline(nodes));
}

export const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

export function plainText(nodes: Node[]): string {
  return collapse(nodes.map(textOf).join(''));
}
