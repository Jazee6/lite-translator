import { afterEach, describe, expect, it, vi } from 'bun:test';
import { decodeInline, encodeInline, toPlainText, type TranslateEvent } from '@lite/core';
import { createGoogleFreeEngine } from './google-free.ts';
import { createMicrosoftFreeEngine } from './microsoft-free.ts';

async function collect(it: AsyncIterable<TranslateEvent>) {
  const out: TranslateEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const signal = new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

describe('microsoft-free', () => {
  it('unescapes the HTML-escaped response so placeholders decode', async () => {
    // Shape and escaping recorded from the live endpoint on 2026-12-18.
    const fetchMock = vi.fn(async () =>
      Response.json([
        {
          translations: [
            { text: '把&lt;a1&gt;&lt;b2&gt;文档&lt;/b2&gt;看完&lt;/a1&gt;，今天就跑。&lt;c3/&gt;' },
          ],
        },
        { translations: [{ text: '第二段&amp;lt;标签&amp;gt;这里。' }] },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    const enc = encodeInline([
      { type: 'text', text: 'Read ' },
      {
        type: 'wrap',
        name: 'a',
        handle: 1,
        children: [
          { type: 'wrap', name: 'b', handle: 2, children: [{ type: 'text', text: 'docs' }] },
        ],
      },
      { type: 'atom', name: 'code', handle: 3 },
    ]);
    const events = await collect(
      createMicrosoftFreeEngine().translate({
        items: [
          { id: 'a', text: enc.text },
          { id: 'b', text: 'Second paragraph &lt;tag&gt; here.' },
        ],
        targetLang: 'zh-CN',
        signal,
      }),
    );
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('to=zh-Hans');
    const [a, b] = events;
    expect(a?.type).toBe('done');
    const decoded = decodeInline(a?.type === 'done' ? a.text : '', enc.slots);
    expect(decoded.ok).toBe(true);
    const plain = decodeInline(b?.type === 'done' ? b.text : '', []);
    expect(toPlainText(plain.nodes)).toBe('第二段<标签>这里。');
  });

  it('maps 429 to a fallbackable error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('slow down', { status: 429 })),
    );
    await expect(
      collect(
        createMicrosoftFreeEngine().translate({
          items: [{ id: 'a', text: 'x' }],
          targetLang: 'zh',
          signal,
        }),
      ),
    ).rejects.toMatchObject({
      code: 'rate-limited',
      fallbackable: true,
    });
  });
});

describe('google-free', () => {
  it('joins sentence segments and reports per-item errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('q=bad')
          ? new Response('no', { status: 429 })
          : Response.json([
              [
                ['你好世界。', 'Hello world. '],
                ['第二句话。', 'Second sentence.'],
              ],
              null,
              'en',
            ]),
      ),
    );
    const events = await collect(
      createGoogleFreeEngine().translate({
        items: [
          { id: 'ok', text: 'Hello world. Second sentence.' },
          { id: 'bad', text: 'bad' },
        ],
        targetLang: 'zh-CN',
        signal,
      }),
    );
    expect(events).toContainEqual({ type: 'done', id: 'ok', text: '你好世界。第二句话。' });
    expect(events.find((e) => e.id === 'bad')).toMatchObject({
      type: 'error',
      error: { code: 'rate-limited' },
    });
  });
});
