import type { InlineOutput } from '@lite/core';
import type { DisplayMode, TranslationStyle } from '../settings';
import { isInlineFlexItem, isVisualAtom, OWN_TAG } from './paragraphs';

export interface RenderTarget {
  host: Element;
  nodes: Node[];
  anonymous: boolean;
  wrapper?: HTMLElement;
  /** Original nodes removed while in Translation Only mode. */
  detached?: boolean;
}

function isBlockHost(t: RenderTarget): boolean {
  // A link in a flex nav is blockified, yet a line break would double the nav's height.
  if (!t.anonymous && isInlineFlexItem(t.host)) return false;
  const display = getComputedStyle(t.host).display;
  return !display.startsWith('inline') && display !== 'contents';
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
    const shell = n.slot.handle.cloneNode(false) as Element;
    shell.removeAttribute('id');
    shell.append(...buildNodes(n.children));
    return shell;
  });
}

function ensureWrapper(t: RenderTarget, style: TranslationStyle): HTMLElement {
  if (t.wrapper) return t.wrapper;
  const w = document.createElement(OWN_TAG.toLowerCase());
  w.setAttribute('data-lt-style', style);
  if (isBlockHost(t)) w.setAttribute('data-lt-block', '');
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
  w.replaceChildren(
    ...(w.hasAttribute('data-lt-block') ? [] : [document.createTextNode(' ')]),
    ...content,
  );
  applyMode(t, mode);
}

/** Switch between Bilingual and Translation Only without re-translating. */
export function applyMode(t: RenderTarget, mode: DisplayMode) {
  const w = t.wrapper;
  if (!w || w.hasAttribute('data-lt-state')) return;
  if (mode === 'translation-only' && !t.detached) {
    for (const n of t.nodes) (n as ChildNode).remove();
    w.setAttribute('data-lt-only', '');
    t.detached = true;
  } else if (mode === 'bilingual' && t.detached) {
    w.before(...t.nodes);
    w.removeAttribute('data-lt-only');
    t.detached = false;
  }
}

export function setStyle(t: RenderTarget, style: TranslationStyle) {
  t.wrapper?.setAttribute('data-lt-style', style);
}

export function restore(t: RenderTarget) {
  if (t.detached && t.wrapper) t.wrapper.before(...t.nodes);
  t.detached = false;
  t.wrapper?.remove();
  t.wrapper = undefined;
}
