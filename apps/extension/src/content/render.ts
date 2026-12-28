import type { InlineOutput } from '@lite/core';
import type { DisplayMode, TranslationStyle } from '../settings';
import { collapse, isContent, isInlineFlexItem, isVisualAtom, OWN_TAG } from './paragraphs';

export interface RenderTarget {
  host: Element;
  nodes: Node[];
  anonymous: boolean;
  lineBreak: boolean;
  wrapper?: HTMLElement;
  /** Sets the translation apart from an original on the same line. */
  gap?: Text;
  /** The translation is a label that must not wrap. */
  nowrap?: boolean;
  /** Where the translation goes unless there is no room (see fit.ts). */
  block?: boolean;
  /** Translation Only: the text taken out of each original text node (ADR-0005). */
  blanked?: Map<Text, string>;
}

/** Characters up to which an inline flex-item translation counts as a label. */
const SHORT_LABEL = 20;
const NBSP = String.fromCharCode(0xa0);
const HIDDEN = 'data-lt-hidden';

function isBlockHost(t: RenderTarget): boolean {
  if (t.lineBreak) return false;
  // A link in a flex nav is blockified, yet a line break would double the nav's height.
  if (!t.anonymous && isInlineFlexItem(t.host)) return false;
  const display = getComputedStyle(t.host).display;
  return !display.startsWith('inline') && display !== 'contents';
}

/** The element without its content, to hold the translation of it. */
function emptyShell(el: Element): Element {
  let shell = el.cloneNode(false) as Element;
  if (el.localName.includes('-')) {
    // A second instance of a component renders its own, missing data over the translation
    // (YouTube's `<yt-formatted-string>`), so only its looks are taken over.
    shell = document.createElement('span');
    for (const { name, value } of el.attributes) shell.setAttribute(name, value);
  }
  shell.removeAttribute('id');
  return shell;
}

/** Build DOM from decoded inline output. Never parses engine output as HTML. */
export function buildNodes(nodes: InlineOutput<Node>[]): Node[] {
  return nodes.map((n) => {
    if (n.type === 'text') return document.createTextNode(n.text);
    if (n.type === 'atom') {
      const clone = n.slot.handle.cloneNode(true);
      // Hidden by the page style sheet while the original sits next to it.
      if (n.slot.handle instanceof Element && isVisualAtom(n.slot.handle))
        (clone as Element).setAttribute('data-lt-media', '');
      return clone;
    }
    const shell = emptyShell(n.slot.handle as Element);
    shell.append(...buildNodes(n.children));
    return shell;
  });
}

function ensureWrapper(t: RenderTarget, style: TranslationStyle): HTMLElement {
  if (t.wrapper) return t.wrapper;
  const w = document.createElement(OWN_TAG.toLowerCase());
  w.setAttribute('data-lt-style', style);
  t.block = isBlockHost(t);
  w.toggleAttribute('data-lt-block', t.block);
  // The original's own <br> then ends the translation's line, so the spacing stays the same.
  if (t.lineBreak) w.setAttribute('data-lt-break', '');
  if (t.anonymous) (t.nodes.at(-1) as ChildNode).after(w);
  else t.host.append(w);
  t.wrapper = w;
  return w;
}

export function showLoading(t: RenderTarget, style: TranslationStyle) {
  const w = ensureWrapper(t, style);
  w.setAttribute('data-lt-state', 'loading');
  w.replaceChildren();
}

export function showStreaming(t: RenderTarget, style: TranslationStyle, text: string) {
  const w = ensureWrapper(t, style);
  w.setAttribute('data-lt-state', 'streaming');
  w.textContent = text;
}

export function showError(
  t: RenderTarget,
  style: TranslationStyle,
  label: string,
  title: string,
  onRetry: () => void,
) {
  const w = ensureWrapper(t, style);
  w.setAttribute('data-lt-state', 'error');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.title = title;
  btn.setAttribute('data-lt-retry', '');
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onRetry();
  });
  w.replaceChildren(btn);
}

export function showTranslation(
  t: RenderTarget,
  style: TranslationStyle,
  mode: DisplayMode,
  content: Node[],
) {
  const w = ensureWrapper(t, style);
  w.removeAttribute('data-lt-state');
  // A short label (a badge, a nav item) in a tight flex row: keep it whole instead of letting
  // the row squeeze it into a column of single characters.
  t.nowrap =
    !t.block &&
    !t.anonymous &&
    isInlineFlexItem(t.host) &&
    content.reduce((n, c) => n + (c.textContent ?? '').trim().length, 0) <= SHORT_LABEL;
  t.gap = document.createTextNode('');
  w.replaceChildren(t.gap, ...content);
  setLayout(t, 'natural');
  applyMode(t, mode);
}

/**
 * `natural`: below a block, beside inline text. `same-line`: beside the original in any case.
 * `hidden`: no room for it in Bilingual mode.
 */
export function setLayout(t: RenderTarget, layout: 'natural' | 'same-line' | 'hidden') {
  const w = t.wrapper;
  if (!w) return;
  w.toggleAttribute('data-lt-unfit', layout === 'hidden');
  if (layout === 'hidden') return;
  const block = !!t.block && layout === 'natural';
  const nowrap = !!t.nowrap || layout === 'same-line';
  w.toggleAttribute('data-lt-block', block);
  w.toggleAttribute('data-lt-nowrap', nowrap);
  if (t.gap) t.gap.data = block || t.lineBreak ? '' : nowrap ? NBSP : ' ';
}

/**
 * Switch between Bilingual and Translation Only without re-translating. The originals stay where
 * they are, only emptied or hidden: frameworks such as React keep references to them and crash
 * when one has left its parent (ADR-0005).
 */
export function applyMode(t: RenderTarget, mode: DisplayMode) {
  const w = t.wrapper;
  if (!w || w.hasAttribute('data-lt-state')) return;
  if (mode === 'translation-only' && !t.blanked) {
    t.blanked = new Map();
    for (const n of t.nodes) {
      if (n instanceof Text) {
        t.blanked.set(n, n.data);
        n.data = '';
      } else if (n instanceof Element) n.setAttribute(HIDDEN, '');
    }
    setLayout(t, 'natural');
    // With no original to be set apart from, the space could end up on a line of its own.
    if (t.gap) t.gap.data = '';
    w.setAttribute('data-lt-only', '');
  } else if (mode === 'bilingual' && t.blanked) {
    reveal(t);
    w.removeAttribute('data-lt-only');
    setLayout(t, 'natural');
  }
}

function reveal(t: RenderTarget) {
  // Text the page has written in the meantime is newer than ours.
  for (const [n, text] of t.blanked ?? []) if (!n.data) n.data = text;
  t.blanked = undefined;
  for (const n of t.nodes) if (n instanceof Element) n.removeAttribute(HIDDEN);
}

/** The original text as it is on the page now, whatever the display mode. */
export function sourceText(t: RenderTarget): string {
  const nodes = t.anonymous
    ? t.nodes.filter((n) => n.parentNode === t.host)
    : [...t.host.childNodes].filter((n) => n !== t.wrapper && isContent(n));
  return collapse(
    nodes
      .map((n) => (n instanceof Text && !n.data && t.blanked?.get(n)) || (n.textContent ?? ''))
      .join(''),
  );
}

export function setStyle(t: RenderTarget, style: TranslationStyle) {
  t.wrapper?.setAttribute('data-lt-style', style);
}

export function restore(t: RenderTarget) {
  if (t.blanked) reveal(t);
  t.wrapper?.remove();
  t.wrapper = undefined;
}
