import type { TranslateItem } from '../types/engine.ts';

export interface BatchLimits {
  maxItems: number;
  maxChars: number;
}

/** Greedy split preserving order; an item longer than maxChars is sent alone. */
export function splitIntoBatches(items: TranslateItem[], limits: BatchLimits): TranslateItem[][] {
  const batches: TranslateItem[][] = [];
  let current: TranslateItem[] = [];
  let chars = 0;
  for (const item of items) {
    const len = item.text.length;
    if (current.length && (current.length >= limits.maxItems || chars + len > limits.maxChars)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += len;
  }
  if (current.length) batches.push(current);
  return batches;
}
