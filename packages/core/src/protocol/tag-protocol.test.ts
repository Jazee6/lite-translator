import { describe, expect, it } from 'bun:test';
import { serializeBatch, TagStreamParser } from './tag-protocol.ts';

const items = [
  { id: 'p-a', text: 'Hello <a1>world</a1>' },
  { id: 'p-b', text: 'Second' },
  { id: 'p-c', text: 'Third' },
];

function feed(parser: TagStreamParser, text: string, size: number) {
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(...parser.push(text.slice(i, i + size)));
  return out;
}

describe('serializeBatch', () => {
  it('numbers paragraphs from 1', () => {
    const { text, ids } = serializeBatch(items);
    expect(text).toBe('<p i="1">Hello <a1>world</a1></p>\n<p i="2">Second</p>\n<p i="3">Third</p>');
    expect([...ids]).toEqual([
      [1, 'p-a'],
      [2, 'p-b'],
      [3, 'p-c'],
    ]);
  });
});

describe('TagStreamParser', () => {
  const { ids } = serializeBatch(items);
  const response =
    'Sure! Here you go:\n```xml\n<p i="1">你好<a1>世界</a1></p>\n<p i="2">第二</p>\n<p i="3">第三</p>\n```';

  for (const size of [1, 3, 7, 1000]) {
    it(`emits each paragraph as it closes (chunk size ${size})`, () => {
      const parser = new TagStreamParser(ids);
      const out = feed(parser, response, size);
      expect(out).toEqual([
        { id: 'p-a', text: '你好<a1>世界</a1>' },
        { id: 'p-b', text: '第二' },
        { id: 'p-c', text: '第三' },
      ]);
      expect(parser.end()).toEqual({ paragraphs: [], missing: [] });
    });
  }

  it('emits paragraphs immediately, before the stream ends', () => {
    const parser = new TagStreamParser(ids);
    expect(parser.push('<p i="1">一</p><p i="2">二')).toEqual([{ id: 'p-a', text: '一' }]);
    expect(parser.push('</p>')).toEqual([{ id: 'p-b', text: '二' }]);
  });

  it('accepts out-of-order paragraphs and ignores duplicates and unknown indices', () => {
    const parser = new TagStreamParser(ids);
    const out = parser.push('<p i="3">三</p><p i="1">一</p><p i="1">again</p><p i="9">x</p>');
    expect(out).toEqual([
      { id: 'p-c', text: '三' },
      { id: 'p-a', text: '一' },
    ]);
    expect(parser.end().missing).toEqual(['p-b']);
  });

  it('treats a new opening tag as the end of an unclosed paragraph', () => {
    const parser = new TagStreamParser(ids);
    const out = parser.push('<p i="1">一\n<p i="2">二</p>');
    expect(out).toEqual([
      { id: 'p-a', text: '一' },
      { id: 'p-b', text: '二' },
    ]);
  });

  it('flushes a trailing unclosed paragraph at end of stream', () => {
    const parser = new TagStreamParser(ids);
    parser.push('<p i=1>一</p><p i="2">二\n```');
    expect(parser.end()).toEqual({ paragraphs: [{ id: 'p-b', text: '二' }], missing: ['p-c'] });
  });

  it('drops a closing tag cut off at end of stream', () => {
    const parser = new TagStreamParser(ids);
    parser.push('<p i="1">一</p><p i="2">二</');
    expect(parser.end().paragraphs).toEqual([{ id: 'p-b', text: '二' }]);
  });

  it('reports the trailing paragraph of a truncated stream as missing', () => {
    const parser = new TagStreamParser(ids);
    parser.push('<p i="1">一</p><p i="2">二 is cut');
    expect(parser.end(false)).toEqual({ paragraphs: [], missing: ['p-b', 'p-c'] });
  });

  it('skips empty paragraphs so they are retried', () => {
    const parser = new TagStreamParser(ids);
    expect(parser.push('<p i="1">  </p>')).toEqual([]);
    expect(parser.end().missing).toEqual(['p-a', 'p-b', 'p-c']);
  });
});
