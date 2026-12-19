import { expect, it } from 'bun:test';
import { splitIntoBatches } from './batching.ts';

const item = (id: string, n: number) => ({ id, text: 'x'.repeat(n) });

it('splits by item count and characters, keeping order', () => {
  const items = [item('a', 5), item('b', 5), item('c', 5), item('d', 20), item('e', 1)];
  const batches = splitIntoBatches(items, { maxItems: 2, maxChars: 12 });
  expect(batches.map((b) => b.map((i) => i.id))).toEqual([['a', 'b'], ['c'], ['d'], ['e']]);
});

it('returns no batches for no items', () => {
  expect(splitIntoBatches([], { maxItems: 5, maxChars: 100 })).toEqual([]);
});
