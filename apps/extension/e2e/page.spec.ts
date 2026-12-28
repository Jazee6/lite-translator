import { expect, msg, seed, test } from './fixtures';

test('popup translates the page, switches display mode and restores the original DOM', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  const original = await page.locator('main').innerHTML();
  const p1 = await page.locator('#p1').innerText();

  // The popup reads the active tab of the current window.
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.bringToFront();
  await popup.reload();
  await popup.getByRole('button', { name: await msg(sw, 'translatePage') }).click();
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await expect(popup.getByText(await msg(sw, 'progress', ['4', '4']))).toBeVisible();

  await popup.getByRole('button', { name: await msg(sw, 'translationOnly') }).click();
  await expect(page.locator('#p1')).toHaveText(/^\[ZH\] The quick brown fox/);
  await expect(page.locator('#p2 a[href="https://example.com/docs"]:visible')).toHaveCount(1);

  await popup.getByRole('button', { name: await msg(sw, 'bilingual') }).click();
  await expect(page.locator('#p1')).toHaveText(new RegExp('^' + p1));

  await popup.getByRole('button', { name: await msg(sw, 'showOriginal') }).click();
  await expect(page.locator('lt-translation')).toHaveCount(0);
  expect(await page.locator('main').innerHTML()).toBe(original);
});

test('context menu title follows the page state', async ({ context, sw, mock, extensionId }) => {
  await seed(sw, mock);
  await sw.evaluate(() => {
    const g = globalThis as unknown as { titles: string[] };
    g.titles = [];
    const update = chrome.contextMenus.update.bind(chrome.contextMenus);
    chrome.contextMenus.update = ((id: string, props: chrome.contextMenus.UpdateProperties) => {
      g.titles.push(String(props.title));
      return update(id, props);
    }) as typeof chrome.contextMenus.update;
  });
  const titles = () =>
    sw.evaluate(() => (globalThis as unknown as { titles: string[] }).titles.at(-1));
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect.poll(titles).toBe(await msg(sw, 'translatePage'));

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.bringToFront();
  await popup.reload();
  await popup.getByRole('button', { name: await msg(sw, 'translatePage') }).click();
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await expect.poll(titles).toBe(await msg(sw, 'showOriginal'));
});

test('selection translation is off by default', async ({ context, sw, mock }) => {
  await sw.evaluate(() => chrome.storage.sync.clear());
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await page.locator('#p1').selectText();
  await page.locator('#p1').dispatchEvent('mouseup');
  await page.waitForTimeout(300);
  await expect(
    page
      .locator('lite-translator-ui')
      .getByRole('button', { name: await msg(sw, 'translateSelection') }),
  ).toHaveCount(0);
});

test('setting changes reach open pages without a reload', async ({ context, sw, mock }) => {
  await sw.evaluate(() => chrome.storage.sync.clear());
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await page.waitForTimeout(300);
  await sw.evaluate(() => chrome.storage.sync.set({ general: { selectionTrigger: 'button' } }));
  const button = page
    .locator('lite-translator-ui')
    .getByRole('button', { name: await msg(sw, 'translateSelection') });
  await expect(async () => {
    await page.locator('#p1').selectText();
    await page.locator('#p1').dispatchEvent('mouseup');
    await expect(button).toBeVisible({ timeout: 500 });
  }).toPass();
});

test('selection UI stays above positioned page elements', async ({ context, sw, mock }) => {
  await seed(sw, mock);
  await sw.evaluate(() =>
    chrome.storage.sync
      .get('general')
      .then(({ general }) =>
        chrome.storage.sync.set({ general: { ...general, selectionTrigger: 'button' } }),
      ),
  );
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await page.evaluate(() => {
    const cover = document.createElement('div');
    cover.style.cssText = 'position:fixed;inset:0;z-index:2147483000;';
    document.body.prepend(cover);
  });
  await page.locator('#p1').selectText();
  await page.locator('#p1').dispatchEvent('mouseup');
  const ui = page.locator('lite-translator-ui');
  // click() fails if the cover intercepts the pointer.
  await ui.getByRole('button', { name: await msg(sw, 'translateSelection') }).click();
  await expect(ui.getByText('[ZH] The quick brown fox')).toBeVisible();
  await ui.getByRole('button', { name: await msg(sw, 'close') }).click();
  await expect(ui.getByText('[ZH] The quick brown fox')).toHaveCount(0);
});

test('options header links to GitHub', async ({ context, extensionId }) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(options.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/Jazee6/lite-translator',
  );
});

test('translates paragraphs added after the page loaded', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const p = document.createElement('p');
    p.id = 'p3';
    p.textContent = 'This paragraph was added later by the page script.';
    document.querySelector('main')!.append(p);
  });
  await expect(page.locator('#p3 lt-translation')).toContainText('[ZH] This paragraph was added');
});

test('icon buttons with hidden tooltips are not translated', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const nav = document.createElement('div');
    nav.id = 'icons';
    nav.innerHTML =
      '<a href="/issues" aria-labelledby="t1"><svg width="16" height="16"></svg></a>' +
      '<span id="t1" popover="auto" aria-hidden="true">All issues</span>' +
      '<a href="/pulls" aria-labelledby="t2"><svg width="16" height="16"></svg></a>' +
      '<span id="t2" popover="auto" aria-hidden="true">All pull requests</span>';
    const p = document.createElement('p');
    p.id = 'p3';
    p.textContent = 'This paragraph was added together with the icons.';
    document.querySelector('main')!.append(nav, p);
  });
  await expect(page.locator('#p3 lt-translation')).toContainText('[ZH]');
  await expect(page.locator('#icons lt-translation')).toHaveCount(0);
  await expect(page.locator('#icons a')).toHaveCount(2);
});

test('screen-reader-only text is not translated', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent =
      '.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}';
    document.head.append(style);
    const box = document.createElement('div');
    box.id = 'sr';
    box.innerHTML =
      '<h2 class="sr-only">Repository navigation</h2>' +
      '<a href="/notifications"><svg width="16" height="16"></svg><span class="sr-only">Notifications</span></a>';
    const p = document.createElement('p');
    p.id = 'p3';
    p.innerHTML =
      'This paragraph keeps its <span class="sr-only">hidden hint</span> visible words.';
    document.querySelector('main')!.append(box, p);
  });
  await expect(page.locator('#p3 lt-translation')).toContainText('[ZH]');
  await expect(page.locator('#sr lt-translation')).toHaveCount(0);
  await expect(page.locator('#sr a')).toHaveCount(1);
});

test('paragraphs inside display: contents wrappers are translated', async ({
  context,
  sw,
  mock,
}) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const shell = document.createElement('div');
    shell.style.display = 'contents';
    shell.innerHTML =
      '<p id="p3">This paragraph sits inside a <span style="display:contents">layout shell</span>.</p>';
    document.querySelector('main')!.append(shell);
  });
  await expect(page.locator('#p3 lt-translation')).toContainText(
    '[ZH] This paragraph sits inside a layout shell',
  );
});

test('logos and hidden labels are not shown twice', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '#login [data-auth="out"]{display:none}';
    document.head.append(style);
    const box = document.createElement('div');
    box.innerHTML =
      '<div id="brand"><a href="/"><svg width="16" height="16"></svg><span>Docs</span></a></div>' +
      '<div id="actions"><a href="/dash" id="login"><span data-auth="out">Log in</span><span data-auth="in">Dashboard</span></a></div>';
    document.querySelector('main')!.append(box);
  });
  const brand = page.locator('#brand lt-translation');
  await expect(brand).toContainText('[ZH]');
  await expect(brand.locator('svg')).toBeHidden();
  await expect(page.locator('#brand > a svg')).toBeVisible();
  const actions = page.locator('#actions lt-translation');
  await expect(actions).toContainText('Dashboard');
  await expect(actions).not.toContainText('Log in');
});

test('flex and grid items are translated one by one', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.innerHTML =
      '<div id="row" style="display:flex;gap:8px"><a href="/feeds">View RSS feeds</a>' +
      '<a href="/rss" style="display:inline-flex"><svg width="16" height="16"></svg>Subscribe to RSS</a></div>' +
      '<div id="col" style="display:flex;flex-direction:column"><div><span>Company</span></div>' +
      '<a href="/about">About</a><a href="/careers">Careers</a></div>' +
      '<p id="p3" style="display:flex"><span>One sentence with <a href="/x">a link</a> inside.</span></p>';
    document.querySelector('main')!.append(box);
  });
  for (const sel of ['#row a[href="/feeds"]', '#row a[href="/rss"]', '#col a[href="/about"]'])
    await expect(page.locator(sel + ' > lt-translation')).toContainText('[ZH]');
  await expect(page.locator('#col a[href="/careers"] > lt-translation')).toHaveText(
    /\[ZH\] Careers/,
  );
  await expect(page.locator('#row > lt-translation, #col > lt-translation')).toHaveCount(0);
  // A nav link stays on one line with its translation.
  expect(
    await page
      .locator('#col a[href="/about"] > lt-translation')
      .evaluate((el) => getComputedStyle(el).display),
  ).toBe('inline');
  await expect(page.locator('#p3 > span > lt-translation')).toContainText('[ZH] One sentence with');
});

test('a flex label hosts its translation on the same line', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.innerHTML =
      '<div id="head" style="display:flex;align-items:center;gap:4px">' +
      '<svg width="16" height="16"></svg><span>Getting started</span></div>';
    document.querySelector('main')!.append(box);
  });
  const tr = page.locator('#head > span > lt-translation');
  await expect(tr).toContainText('[ZH] Getting started');
  expect(await tr.evaluate((el) => getComputedStyle(el).display)).toBe('inline');
  await expect(page.locator('#head > lt-translation')).toHaveCount(0);
});

test('a short label in a tight flex row is not broken apart', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.innerHTML =
      '<div style="display:flex"><a id="brand" href="/" style="display:flex;width:60px;gap:4px">' +
      '<svg width="40" height="16"></svg><span id="badge">Docs</span></a></div>';
    document.querySelector('main')!.append(box);
  });
  const tr = page.locator('#badge > lt-translation');
  await expect(tr).toContainText('[ZH] Docs');
  const lines = await page.locator('#badge').evaluate((el) => {
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
    return Math.round(el.getBoundingClientRect().height / lh);
  });
  expect(lines).toBe(1);
});

test('labels in fixed-height boxes stay on one line or go untranslated', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const pill = 'display:inline-flex;align-items:center;height:40px;line-height:40px;';
    const box = document.createElement('div');
    box.innerHTML =
      `<div><a id="wide" href="#" style="${pill}"><div>Sign in</div></a></div>` +
      `<div><a id="tight" href="#" style="${pill}width:70px"><div>Watch</div></a></div>` +
      '<div id="bar" style="display:flex;height:56px;align-items:center"><div style="display:flex"><span id="login">' +
      '<a href="#" style="display:block;padding:8px">Log in</a></span>' +
      '<a id="join" href="#" style="display:flex;padding:8px;white-space:nowrap">Create account</a></div></div>' +
      '<div style="width:300px"><div id="grows">Growing box</div></div>';
    document.querySelector('main')!.append(box);
  });
  const tr = (id: string) => page.locator(`#${id} lt-translation`);
  const top = (sel: string) =>
    page.locator(sel).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects()[0]!.top;
    });

  // Room beside the original: same line, inside the button.
  await expect(tr('wide')).toHaveText('[ZH] Sign in');
  await expect(tr('wide')).toBeVisible();
  expect(Math.abs((await top('#wide > div')) - (await top('#wide lt-translation')))).toBeLessThan(
    6,
  );
  // No room at all: the original stays as it was.
  await expect(tr('tight')).toHaveText('[ZH] Watch');
  await expect(tr('tight')).toBeHidden();
  // One label that does not fit must not cost its neighbour the translation.
  await expect(tr('login')).toBeHidden();
  await expect(tr('join')).toBeVisible();
  // A box that can grow keeps the translation on a line of its own.
  await expect(tr('grows')).toHaveCSS('display', 'block');

  // Translation Only always has room, and adds no line for the space that set it apart.
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.bringToFront();
  await popup.reload();
  const setMode = async (label: string) =>
    popup.getByRole('button', { name: await msg(sw, label) }).click();
  await setMode('translationOnly');
  await expect(page.locator('#tight lt-translation[data-lt-only]')).toHaveCount(1);
  await expect(page.locator('#login lt-translation a')).toBeVisible();
  expect(await tr('join').textContent()).toMatch(/^\[ZH\]/);
  await setMode('bilingual');
  await expect(page.locator('#wide lt-translation[data-lt-only]')).toHaveCount(0);
  await expect(tr('tight')).toBeHidden();
  await expect(tr('wide')).toBeVisible();
});

test('translations identical to the original are not shown', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH]');
  await page.evaluate(() => {
    const nav = document.createElement('nav');
    nav.id = 'names';
    nav.style.display = 'flex';
    nav.innerHTML = '<a href="/api">API</a><a href="/trust">Trust Hub</a><a href="/docs">Docs</a>';
    document.querySelector('main')!.append(nav);
  });
  await expect(page.locator('#names a[href="/docs"] lt-translation')).toContainText('[ZH] Docs');
  await expect(page.locator('#names a[href="/api"] lt-translation')).toHaveCount(0);
  await expect(page.locator('#names a[href="/trust"] lt-translation')).toHaveCount(0);
});

test('AI failures show a per-paragraph error with a working retry', async ({
  context,
  sw,
  mock,
}) => {
  await seed(sw, mock, { alwaysSite: true });
  mock.failing = true;
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  const retry = page.locator('#p1 lt-translation [data-lt-retry]');
  await expect(retry).toHaveText(await msg(sw, 'retry'));

  mock.failing = false;
  await retry.click();
  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH] The quick brown fox');
});

test('works on pages with a strict CSP (styles included)', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/csp');
  const tr = page.locator('#p1 lt-translation');
  await expect(tr).toContainText('[ZH]');
  // Page style sheet applied: block display + muted opacity.
  expect(await tr.evaluate((el) => getComputedStyle(el).display)).toBe('block');
  expect(await tr.evaluate((el) => getComputedStyle(el).opacity)).toBe('0.78');

  await page.locator('#p2').selectText();
  await page.locator('#p2').dispatchEvent('mouseup');
  const button = page.locator('lite-translator-ui').getByRole('button', {
    name: await msg(sw, 'translateSelection'),
  });
  await expect(button).toBeVisible();
  const styles = await button.evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: s.borderTopLeftRadius, shadow: s.boxShadow, position: s.position };
  });
  expect(styles.position).toBe('fixed');
  expect(styles.radius).not.toBe('0px');
  expect(styles.shadow).not.toBe('none');
});
