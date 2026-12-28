import type { TranslateEvent } from '@lite/core';
import { afterEach, expect, it } from 'bun:test';
import { createAiEngine } from './ai-engine.ts';

let server: Bun.Server<undefined> | undefined;
afterEach(() => server?.stop(true));

const chunk = (content: string, finish: string | null = null) =>
  `data: ${JSON.stringify({
    id: 'x',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'm',
    choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: finish }],
  })}\n\n`;

/** OpenAI-compatible endpoint that sends `parts` and, unless told to end, then stalls. */
function serve(parts: string[], end = true) {
  const bodies: Record<string, unknown>[] = [];
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      bodies.push((await req.json()) as Record<string, unknown>);
      const body = new ReadableStream({
        start(c) {
          for (const p of parts) c.enqueue(new TextEncoder().encode(p));
          if (end) c.close();
        },
      });
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
    },
  });
  return { baseURL: server.url.href + 'v1', bodies };
}

async function translate(baseURL: string, idleMs?: number) {
  const provider = {
    id: 'p',
    name: 'P',
    protocol: 'openai-compatible' as const,
    baseURL,
    apiKey: 'k',
  };
  const events: TranslateEvent[] = [];
  for await (const e of createAiEngine(provider, 'm', idleMs).translate({
    items: [{ id: 'a', text: 'Hello' }],
    targetLang: 'zh',
    signal: new AbortController().signal,
  }))
    events.push(e);
  return events;
}

it('streams a translation and leaves sampling to the model', async () => {
  const { baseURL, bodies } = serve([chunk('你'), chunk('好'), chunk('', 'stop')]);
  expect((await translate(baseURL)).at(-1)).toEqual({ type: 'done', id: 'a', text: '你好' });
  expect(bodies[0]).not.toHaveProperty('temperature');
});

it('fails instead of returning output cut off by the token limit', async () => {
  const { baseURL } = serve([chunk('你'), chunk('', 'length')]);
  await expect(translate(baseURL)).rejects.toMatchObject({ code: 'truncated' });
});

it('gives up on a model that stops responding', async () => {
  const { baseURL } = serve([chunk('你')], false);
  await expect(translate(baseURL, 200)).rejects.toMatchObject({ code: 'network' });
});
