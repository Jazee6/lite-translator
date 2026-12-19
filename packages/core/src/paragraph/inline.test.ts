import { describe, expect, it } from 'bun:test';
import {
  decodeInline,
  encodeInline,
  stripPlaceholders,
  toPlainText,
  type InlineInput,
} from './inline.ts';

const para: InlineInput<string>[] = [
  { type: 'text', text: 'Read ' },
  {
    type: 'wrap',
    name: 'a',
    handle: 'A',
    children: [
      { type: 'text', text: 'the ' },
      { type: 'wrap', name: 'b', handle: 'B', children: [{ type: 'text', text: 'docs' }] },
    ],
  },
  { type: 'text', text: ' and run ' },
  { type: 'atom', name: 'code', handle: 'C' },
  { type: 'text', text: ' if 1 < 2 & 3 > 2.' },
];

describe('encodeInline', () => {
  it('encodes xml placeholders and escapes text', () => {
    const { text, slots } = encodeInline(para);
    expect(text).toBe('Read <a1>the <b2>docs</b2></a1> and run <c3/> if 1 &lt; 2 &amp; 3 &gt; 2.');
    expect(slots.map((s) => [s.index, s.kind, s.handle])).toEqual([
      [1, 'wrap', 'A'],
      [2, 'wrap', 'B'],
      [3, 'atom', 'C'],
    ]);
  });

  it('encodes bracket placeholders', () => {
    expect(encodeInline(para, 'bracket').text).toBe(
      'Read ⟦1⟧the ⟦2⟧docs⟦/2⟧⟦/1⟧ and run ⟦=3⟧ if 1 &lt; 2 &amp; 3 &gt; 2.',
    );
  });
});

describe('decodeInline', () => {
  const { slots } = encodeInline(para);

  it('rebuilds the tree from a reordered translation', () => {
    const r = decodeInline('运行 <c3/> 前阅读<a1><b2>文档</b2>说明</a1>，1 &lt; 2。', slots);
    expect(r.ok).toBe(true);
    expect(toPlainText(r.nodes, (s) => `[${s.handle}]`)).toBe('运行 [C] 前阅读文档说明，1 < 2。');
    const wrap = r.nodes[3];
    expect(wrap?.type === 'wrap' && wrap.slot.handle).toBe('A');
  });

  it('tolerates whitespace and case mangled by MT engines', () => {
    const r = decodeInline('< A1 >x< B2 >y</ b2 ></a1> <C3 />', slots);
    expect(r.ok).toBe(true);
  });

  it('falls back when a placeholder is missing', () => {
    const r = decodeInline('阅读<a1>文档</a1>，运行 <c3/>', slots);
    expect(r.ok).toBe(false);
    expect(toPlainText(r.nodes, (s) => `[${s.handle}]`)).toBe('阅读文档，运行 [C]');
  });

  it('falls back when nesting is broken', () => {
    expect(decodeInline('<a1><b2>x</a1></b2><c3/>', slots).ok).toBe(false);
  });

  it('falls back on unknown or duplicated placeholders', () => {
    expect(decodeInline('<a1><b2>x</b2></a1><c3/><c3/>', slots).ok).toBe(false);
    expect(decodeInline('<a1><b2>x</b2></a1><c3/><d9/>', slots).ok).toBe(false);
  });

  it('round-trips bracket encoding', () => {
    const enc = encodeInline(para, 'bracket');
    const r = decodeInline('⟦=3⟧ ⟦1⟧⟦2⟧文档⟦/2⟧⟦/1⟧', enc.slots, 'bracket');
    expect(r.ok).toBe(true);
  });

  it('handles paragraphs without placeholders', () => {
    const r = decodeInline('你好 &amp; 再见', []);
    expect(r).toEqual({ ok: true, nodes: [{ type: 'text', text: '你好 & 再见' }] });
  });
});

it('stripPlaceholders removes tags and unescapes', () => {
  expect(stripPlaceholders('Read <a1>the</a1> <c3/> 1 &lt; 2')).toBe('Read the  1 < 2');
});
