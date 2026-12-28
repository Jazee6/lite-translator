import { createServer, type Server } from 'node:http';

/**
 * Local OpenAI-compatible endpoint + fixture pages. Replies "[ZH] <input>" and keeps the numbered
 * tag protocol intact, so the whole pipeline (port stream, tag parser, placeholders) is exercised.
 * Names in UNTRANSLATED come back unchanged, as a real Engine does with product names.
 */
export interface MockAi {
  url: string;
  requests: { prompt: string; instructions: string }[];
  /** While true, completions answer 500 (to exercise per-paragraph errors and retry). */
  failing: boolean;
  /** While true, batch answers stop half way through, as if the output limit was reached. */
  truncating: boolean;
  close(): Promise<void>;
}

const FIXTURE = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Fixture</title></head>
  <body>
    <main>
      <h1>Lite Translator fixture page</h1>
      <p id="p1">The quick brown fox jumps over the lazy dog near the river bank.</p>
      <p id="p2">Read the <a href="https://example.com/docs">documentation</a> before you start, it explains everything.</p>
      <ul><li id="li1">Lists are translated item by item, each one on its own line.</li></ul>
      <pre>const code = "never translated";</pre>
    </main>
  </body>
</html>`;

const UNTRANSLATED = new Set(['API', 'Trust Hub']);

function translate(prompt: string): string {
  if (!prompt.includes('<p i="')) return '[ZH] ' + prompt;
  return prompt.replace(/<p i="(\d+)">([\s\S]*?)<\/p>/g, (_m, i: string, body: string) => {
    const keep = UNTRANSLATED.has(body.replace(/<[^>]*>/g, '').trim());
    return `<p i="${i}">${keep ? '' : '[ZH] '}${body}</p>`;
  });
}

function chunk(content: string, finish: string | null = null) {
  return `data: ${JSON.stringify({
    id: 'mock',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'mock-model',
    choices: [
      { index: 0, delta: content ? { role: 'assistant', content } : {}, finish_reason: finish },
    ],
  })}\n\n`;
}

export async function startMockAi(): Promise<MockAi> {
  const requests: MockAi['requests'] = [];
  const mock: MockAi = {
    url: '',
    requests,
    failing: false,
    truncating: false,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
  const server: Server = createServer((req, res) => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    if (req.method === 'OPTIONS') return void res.end();
    if (req.url === '/page' || req.url === '/csp') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      if (req.url === '/csp')
        res.setHeader(
          'content-security-policy',
          "default-src 'self'; style-src 'self'; script-src 'self'",
        );
      return void res.end(FIXTURE);
    }
    if (req.url?.endsWith('/chat/completions')) {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        const json = JSON.parse(body) as { messages: { role: string; content: string }[] };
        const prompt = json.messages.findLast((m) => m.role === 'user')?.content ?? '';
        const instructions = json.messages.find((m) => m.role === 'system')?.content ?? '';
        requests.push({ prompt, instructions });
        if (mock.failing) {
          res.writeHead(500, { 'content-type': 'application/json' });
          return void res.end(JSON.stringify({ error: { message: 'mock failure' } }));
        }
        const whole = translate(prompt);
        const cut = mock.truncating && prompt.startsWith('<p i=');
        const out = cut ? whole.slice(0, whole.length / 2) : whole;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        // Split mid-tag to exercise the streaming parser.
        const step = Math.max(1, Math.ceil(out.length / 4));
        for (let i = 0; i < out.length; i += step) res.write(chunk(out.slice(i, i + step)));
        res.write(chunk('', cut ? 'length' : 'stop'));
        res.end('data: [DONE]\n\n');
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  mock.url = `http://127.0.0.1:${port}`;
  return mock;
}
