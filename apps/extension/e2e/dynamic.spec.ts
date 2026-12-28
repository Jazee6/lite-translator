import type { BrowserContext, Page, Worker } from '@playwright/test';
import { expect, msg, seed, test } from './fixtures';
import type { MockAi } from './mock-ai';

/** The fixture page, already translated. */
async function open(context: BrowserContext, sw: Worker, mock: MockAi): Promise<Page> {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  return page;
}

const append = (page: Page, html: string) =>
  page.evaluate((h) => {
    const box = document.createElement('div');
    box.innerHTML = h;
    document.querySelector('main')!.append(box);
  }, html);

test('a very long paragraph is translated in pieces and does not block its batch', async ({
  context,
  sw,
  mock,
}) => {
  const page = await open(context, sw, mock);
  const long = 'This is a long sentence. '.repeat(900);
  await append(page, `<p id="short">A short neighbour paragraph.</p><p id="long">${long}</p>`);
  await expect(page.locator('#short lt-translation')).toContainText('[ZH] A short neighbour');
  const tr = page.locator('#long lt-translation');
  await expect(tr).toContainText('[ZH] This is a long sentence.');
  await expect(tr).not.toHaveAttribute('data-lt-state');
  expect((await tr.textContent())!.match(/This is a long sentence\./g)).toHaveLength(900);
});

test('text split by blank lines is translated run by run', async ({ context, sw, mock }) => {
  const page = await open(context, sw, mock);
  await append(
    page,
    '<div id="ch"><font>First line of it.<br>Same paragraph still.<br><br>The second paragraph.<br> <br>The third one.</font></div>',
  );
  const tr = page.locator('#ch lt-translation');
  await expect(tr).toHaveCount(3);
  await expect(tr.nth(1)).toHaveText('[ZH] The second paragraph.');
  // Line on which each piece of text starts: every translation is right below its original and
  // exactly one blank line separates the paragraphs, as before.
  const lines = await page.locator('#ch font').evaluate((el) => {
    const tops: number[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.nodeValue!.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      tops.push(range.getBoundingClientRect().top);
    }
    const height = tops[1]! - tops[0]!;
    return tops.map((top) => Math.round((top - tops[0]!) / height));
  });
  expect(lines).toEqual([0, 1, 2, 3, 5, 6, 8, 9]);
});

test('code and opted-out content filled in later stay untranslated', async ({
  context,
  sw,
  mock,
}) => {
  const page = await open(context, sw, mock);
  await append(page, '<pre><code id="c">return value</code></pre><p id="no" translate="no">x</p>');
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    document.querySelector('#c')!.innerHTML = '<span>return</span> <span>value</span>';
    document.querySelector('#no')!.innerHTML = '<span>Brand Name</span>';
  });
  await append(page, '<p id="last">This paragraph was added after the code.</p>');
  await expect(page.locator('#last lt-translation')).toContainText('[ZH]');
  await expect(page.locator('#c lt-translation, #no lt-translation')).toHaveCount(0);
});

test('content built up piece by piece is translated once', async ({ context, sw, mock }) => {
  const page = await open(context, sw, mock);
  await page.evaluate(async () => {
    const tick = () => new Promise((r) => setTimeout(r));
    const add = (parent: Element, tag: string) => parent.appendChild(document.createElement(tag));
    const box = add(document.querySelector('main')!, 'div');
    box.id = 'nest';
    await tick();
    const p = add(box, 'p');
    await tick();
    add(p, 'span').textContent = 'Built up piece by piece.';
  });
  const tr = page.locator('#nest lt-translation');
  await expect(tr).toHaveText('[ZH] Built up piece by piece.');
  await page.waitForTimeout(1500);
  await expect(tr).toHaveCount(1);
});

test('tabs and accordions are translated once they open', async ({ context, sw, mock }) => {
  const page = await open(context, sw, mock);
  await append(
    page,
    '<details id="d"><summary>Open the answer</summary><p>The answer was hidden at first.</p></details>' +
      '<div id="tab" style="display:none"><p>Second tab content is here.</p></div>',
  );
  await expect(page.locator('#d summary lt-translation')).toContainText('[ZH]');
  await expect(page.locator('#d p lt-translation, #tab lt-translation')).toHaveCount(0);
  await page.evaluate(() => {
    document.querySelector<HTMLDetailsElement>('#d')!.open = true;
    document.querySelector<HTMLElement>('#tab')!.style.display = 'block';
  });
  await expect(page.locator('#d p lt-translation')).toContainText('[ZH] The answer was hidden');
  await expect(page.locator('#tab p lt-translation')).toContainText('[ZH] Second tab content');
});

test('text the page changes or fills in later is translated again', async ({
  context,
  sw,
  mock,
}) => {
  const page = await open(context, sw, mock);
  await append(page, '<p id="empty"></p>');
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    document.querySelector('#empty')!.textContent = 'This text arrived after a fetch.';
    document.querySelector('#p1')!.textContent = 'The page replaced this paragraph.';
    document.querySelector('#li1')!.firstChild!.nodeValue = 'The page edited this item in place.';
  });
  for (const [id, text] of [
    ['empty', 'This text arrived after a fetch.'],
    ['p1', 'The page replaced this paragraph.'],
    ['li1', 'The page edited this item in place.'],
  ])
    await expect(page.locator('#' + id)).toHaveText(`${text}[ZH] ${text}`);
});

test('a paragraph that never stops changing is left alone', async ({ context, sw, mock }) => {
  test.slow();
  const page = await open(context, sw, mock);
  const before = mock.requests.length;
  await page.evaluate(() => {
    let n = 0;
    setInterval(() => {
      document.querySelector('#p1')!.firstChild!.nodeValue = `Updated some ${++n} moments ago.`;
    }, 1500);
  });
  await page.waitForTimeout(16_000);
  await expect(page.locator('#p1 lt-translation')).toHaveCount(0);
  expect(mock.requests.length - before).toBeLessThanOrEqual(5);
});

test('translation only keeps the nodes a framework holds on to', async ({ context, sw, mock }) => {
  const page = await open(context, sw, mock);
  await sw.evaluate(async () => {
    const { general } = await chrome.storage.sync.get('general');
    await chrome.storage.sync.set({
      general: { ...(general as object), displayMode: 'translation-only' },
    });
  });
  await page.reload();
  await expect(page.locator('#p2 lt-translation')).toContainText('[ZH]');
  await expect(page.locator('#p2 > a')).toBeHidden();
  await expect(page.locator('#p2 lt-translation a')).toBeVisible();
  expect(await page.locator('#p2').evaluate((el) => (el as HTMLElement).innerText)).toMatch(
    /^\[ZH\] Read the documentation/,
  );

  // What React does on an update: act on nodes it created, through their original parent.
  await append(page, '<p id="r"><b>Breaking news: </b>the river has risen again.</p>');
  await expect(page.locator('#r lt-translation')).toContainText('[ZH] Breaking news');
  await page.evaluate(() => {
    const p = document.querySelector('#r')!;
    const [b, text] = p.childNodes;
    p.removeChild(b!);
    const i = document.createElement('i');
    i.textContent = 'Update: ';
    p.insertBefore(i, text!);
  });
  await expect(page.locator('#r lt-translation')).toHaveText(
    '[ZH] Update: the river has risen again.',
  );
  await expect(page.locator('#r > i')).toBeHidden();
});

test('identical paragraphs are sent to the engine once', async ({ context, sw, mock }) => {
  const page = await open(context, sw, mock);
  const before = mock.requests.length;
  await append(page, '<p class="r">Reply to this comment</p>'.repeat(15));
  await expect(page.locator('.r lt-translation')).toHaveText(
    Array.from({ length: 15 }, () => '[ZH] Reply to this comment'),
  );
  const sent = mock.requests.slice(before).map((r) => r.prompt);
  expect(sent.join('\n').match(/Reply to this comment/g)).toHaveLength(1);
});

test('foreign text on a page in the target language is translated', async ({
  context,
  sw,
  mock,
}) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.route('**/page', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<html lang="zh-CN"><body><p>${'这是一个用简体中文书写的网页，讨论最近的天气和旅行计划。'.repeat(8)}</p>
        <p id="en">The weather has been lovely here and we would like to visit again.</p></body></html>`,
    }),
  );
  await page.goto(mock.url + '/page');
  await expect(page.locator('#en lt-translation')).toContainText('[ZH] The weather');
  await expect(page.locator('lt-translation')).toHaveCount(1);
  expect(mock.requests.at(-1)!.instructions).toContain('from English into Simplified Chinese');
});

test('text in the language of a target-language page is not translated into itself', async ({
  context,
  sw,
  mock,
}) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  // Too short, or too mixed with Latin names, for the language detector to be sure.
  await page.route('**/page', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<html lang="zh-CN"><body><p>${'这是一个用简体中文书写的网页，讨论最近的天气和旅行计划。'.repeat(8)}</p>
        <h3>发行时间与版本</h3>
        <p>现有框架如jQuery和Node.js等受到完全支持。这些库的类型声明在源代码中提供。</p>
        <p id="en">The weather has been lovely here and we would like to visit again.</p></body></html>`,
    }),
  );
  await page.goto(mock.url + '/page');
  await expect(page.locator('#en lt-translation')).toContainText('[ZH] The weather');
  await page.waitForTimeout(500);
  await expect(page.locator('lt-translation')).toHaveCount(1);
});

test('custom elements neither swallow a translation nor show their text twice', async ({
  context,
  sw,
  mock,
}) => {
  const page = await open(context, sw, mock);
  await page.evaluate(() => {
    // Like YouTube's <yt-formatted-string>: renders its own data, dropping any other content.
    customElements.define(
      'x-text',
      class extends HTMLElement {
        connectedCallback() {
          this.textContent =
            this.dataset['text'] && !this.closest('lt-translation') ? this.dataset['text'] : '';
        }
      },
    );
    // Like GitHub's <relative-time>: draws in a shadow root, its light text is only a fallback.
    customElements.define(
      'x-time',
      class extends HTMLElement {
        connectedCallback() {
          if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).textContent = '5 days ago';
        }
      },
    );
  });
  await append(
    page,
    `<h3 id="title"><a href="#"><x-text class="t" data-text="A video title drawn by a component"></x-text></a></h3>
     <div id="when"><x-time>Monday, October 14</x-time></div><p id="after">The last paragraph.</p>`,
  );
  await expect(page.locator('#title lt-translation')).toHaveText(
    '[ZH] A video title drawn by a component',
  );
  await expect(page.locator('#title lt-translation .t')).toHaveCount(1);
  await expect(page.locator('#after lt-translation')).toContainText('[ZH] The last paragraph.');
  await expect(page.locator('#when lt-translation')).toHaveCount(0);
});

test('output cut off by the token limit is retried, never cached', async ({
  context,
  sw,
  mock,
}) => {
  mock.truncating = true;
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('lt-translation:not([data-lt-state])')).toHaveCount(4);
  await expect(page.locator('#li1 lt-translation')).toHaveText(
    '[ZH] Lists are translated item by item, each one on its own line.',
  );
  await expect(page.locator('#p1 lt-translation')).toContainText('near the river bank.');
});

test('history records cached translations and keeps one entry each', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  const history = () =>
    panel.evaluate(
      () =>
        new Promise<{ original: string }[]>((resolve) => {
          const open = indexedDB.open('lite-translator');
          open.onsuccess = () => {
            const all = open.result.transaction('history').objectStore('history').getAll();
            all.onsuccess = () => {
              open.result.close();
              resolve(all.result as { original: string }[]);
            };
          };
        }),
    );
  const run = async (text: string) => {
    await panel.locator('textarea').fill(text);
    await panel.getByRole('button', { name: await msg(sw, 'translate'), exact: true }).click();
  };
  const originals = async () => (await history()).map((h) => h.original);
  await run('Good morning');
  await expect.poll(originals).toEqual(['Good morning']);
  await run('Good night');
  await expect.poll(originals).toEqual(['Good morning', 'Good night']);
  const requests = mock.requests.length;
  await run('Good morning');
  await expect.poll(originals).toEqual(['Good night', 'Good morning']);
  expect(mock.requests).toHaveLength(requests);
});
