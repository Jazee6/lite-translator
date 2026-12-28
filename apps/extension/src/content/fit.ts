import { setLayout, type RenderTarget } from './render';

/** Original and translation up to this long count as a label (a button, a nav item). */
const LABEL_CHARS = 40;
/** Boxes taller than this hold content, not a label. */
const LABEL_BOX_PX = 100;
const MAX_DEPTH = 6;
const TOLERANCE_PX = 2;

interface Box {
  el: Element;
  height: number;
  scrollWidth: number;
}

/**
 * Keep the translations of labels inside boxes that do not grow, such as a 40px button: a line
 * below pushes the original out of it, so the translation moves to the same line, and is hidden
 * when there is no room either. Every step measures all targets before it changes any, so a call
 * costs a few layouts however many targets there are.
 */
export function fitLabels(targets: Iterable<RenderTarget>) {
  const labels = [...targets].filter(isLabel);
  if (!labels.length) return;
  for (const t of labels) setLayout(t, 'hidden');
  const boxes = new Map(labels.map((t) => [t, smallBoxes(t)]));
  for (const t of labels) setLayout(t, 'natural');
  const tooTall = labels.filter((t) => overflowsBelow(t, boxes.get(t)!));
  for (const t of tooTall) setLayout(t, 'same-line');
  const unfit = tooTall.filter(
    (t) => overflowsBelow(t, boxes.get(t)!) || overflowsAside(t, boxes.get(t)!),
  );
  for (const t of unfit) setLayout(t, 'hidden');
}

/** What is drawn, not the element's box: a flex row stretches that to the height of its tallest item. */
function contentRect(el: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect();
}

function isLabel(t: RenderTarget): boolean {
  const w = t.wrapper;
  if (!w?.isConnected || t.blanked || w.hasAttribute('data-lt-state')) return false;
  const original = t.nodes.reduce((n, c) => n + (c.textContent ?? '').trim().length, 0);
  return original <= LABEL_CHARS && (w.textContent ?? '').trim().length <= LABEL_CHARS;
}

/** The host and the small boxes around it that contain it, measured without the translation. */
function smallBoxes(t: RenderTarget): Box[] {
  const boxes: Box[] = [];
  const host = t.host.getBoundingClientRect();
  let el: Element | null = t.host;
  for (let i = 0; el && el !== document.body && i < MAX_DEPTH; i++, el = el.parentElement) {
    const { position, overflowY } = getComputedStyle(el);
    if (overflowY === 'auto' || overflowY === 'scroll') break;
    const r = el.getBoundingClientRect();
    if (r.height > LABEL_BOX_PX) break;
    const contains = r.top <= host.top + TOLERANCE_PX && r.bottom >= host.bottom - TOLERANCE_PX;
    if (r.height && contains) boxes.push({ el, height: r.height, scrollWidth: el.scrollWidth });
    // Out of flow: the boxes further out do not lay it out.
    if (position === 'absolute' || position === 'fixed') break;
  }
  return boxes;
}

/** The translation takes a line below the original, and a box has not grown to hold it. */
function overflowsBelow(t: RenderTarget, boxes: Box[]): boolean {
  const w = contentRect(t.wrapper!);
  const range = document.createRange();
  range.setStartBefore(t.nodes[0]!);
  range.setEndAfter(t.nodes.at(-1)!);
  // On the original's own line it cannot be what makes the content too tall.
  if (w.bottom - range.getBoundingClientRect().bottom <= w.height / 3) return false;
  return boxes.some(({ el, height }) => {
    const r = el.getBoundingClientRect();
    const grown = r.height > height + TOLERANCE_PX;
    return !grown && (w.bottom > r.bottom + TOLERANCE_PX || w.top < r.top - TOLERANCE_PX);
  });
}

function overflowsAside(t: RenderTarget, boxes: Box[]): boolean {
  const w = contentRect(t.wrapper!);
  return boxes.some(({ el, scrollWidth }) => {
    const r = el.getBoundingClientRect();
    return (
      w.right > r.right + TOLERANCE_PX ||
      w.left < r.left - TOLERANCE_PX ||
      // Pushes its neighbours out instead.
      (el.scrollWidth > scrollWidth && el.scrollWidth > el.clientWidth + TOLERANCE_PX)
    );
  });
}
