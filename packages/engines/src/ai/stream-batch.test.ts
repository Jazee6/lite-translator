import { EngineError, type TranslateEvent } from '@lite/core';
import { expect, it } from 'bun:test';
import { translateWithModel, type TextStreamRunner } from './stream-batch.ts';

const signal = new AbortController().signal;

async function collect(it: AsyncIterable<TranslateEvent>) {
  const out: TranslateEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

function runner(
  responses: ((prompt: string) => string)[],
): TextStreamRunner & { calls: string[][] } {
  const calls: string[][] = [];
  const fn = async function* (instructions: string, prompt: string) {
    calls.push([instructions, prompt]);
    const text = (responses[calls.length - 1] ?? (() => ''))(prompt);
    for (let i = 0; i < text.length; i += 4) yield text.slice(i, i + 4);
  };
  return Object.assign(fn, { calls });
}

it('streams a single item as deltas then done', async () => {
  const run = runner([() => '你好，世界']);
  const events = await collect(
    translateWithModel(
      { items: [{ id: 'x', text: 'Hello, world' }], targetLang: 'zh', signal },
      run,
    ),
  );
  expect(
    events
      .filter((e) => e.type === 'delta')
      .map((e) => (e.type === 'delta' ? e.text : ''))
      .join(''),
  ).toBe('你好，世界');
  expect(events.at(-1)).toEqual({ type: 'done', id: 'x', text: '你好，世界' });
  expect(run.calls[0]?.[0]).not.toContain('<p i="N">');
});

it('uses the tag protocol for batches and retries missing paragraphs once', async () => {
  const run = runner([() => '<p i="1">一</p>\n<p i="3">三</p>', () => '二']);
  const events = await collect(
    translateWithModel(
      {
        items: [
          { id: 'a', text: 'One' },
          { id: 'b', text: 'Two' },
          { id: 'c', text: 'Three' },
        ],
        targetLang: 'zh',
        terms: [{ source: 'Two', target: '贰' }],
        signal,
      },
      run,
    ),
  );
  expect(events).toEqual([
    { type: 'done', id: 'a', text: '一' },
    { type: 'done', id: 'c', text: '三' },
    { type: 'done', id: 'b', text: '二' },
  ]);
  expect(run.calls).toHaveLength(2);
  expect(run.calls[0]?.[1]).toContain('<p i="2">Two</p>');
  expect(run.calls[1]?.[0]).toContain('Two → 贰');
});

it('retries the paragraph a truncated stream cut off instead of keeping half of it', async () => {
  const run: TextStreamRunner = async function* (_i, prompt) {
    if (!prompt.startsWith('<p')) return yield '二，完整';
    yield '<p i="1">一</p><p i="2">二，';
    throw new EngineError('truncated', 'length');
  };
  const events = await collect(
    translateWithModel(
      {
        items: [
          { id: 'a', text: 'One' },
          { id: 'b', text: 'Two' },
        ],
        targetLang: 'zh',
        signal,
      },
      run,
    ),
  );
  expect(events).toEqual([
    { type: 'done', id: 'a', text: '一' },
    { type: 'done', id: 'b', text: '二，完整' },
  ]);
});

it('reports an error for a paragraph whose retry fails', async () => {
  const run: TextStreamRunner = async function* (_i, prompt) {
    if (prompt.startsWith('<p')) yield '<p i="1">一</p>';
    else throw new EngineError('rate-limited', 'slow');
  };
  const events = await collect(
    translateWithModel(
      {
        items: [
          { id: 'a', text: 'One' },
          { id: 'b', text: 'Two' },
        ],
        targetLang: 'zh',
        signal,
      },
      run,
    ),
  );
  expect(events[1]).toMatchObject({ type: 'error', id: 'b', error: { code: 'rate-limited' } });
});
