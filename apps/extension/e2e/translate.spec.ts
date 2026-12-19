import { escapeRe, expect, msg, seed, test } from './fixtures';

test('auto-translates a page with an AI engine, keeping inline links', async ({
  context,
  sw,
  mock,
  storageErrors,
}) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');

  await expect(page.locator('#p1 lt-translation')).toContainText('[ZH] The quick brown fox');
  await expect(page.locator('#p2 lt-translation a[href="https://example.com/docs"]')).toHaveText(
    'documentation',
  );
  await expect(page.locator('#li1 lt-translation')).toContainText('[ZH]');
  await expect(page.locator('pre lt-translation')).toHaveCount(0);
  // Batched: several paragraphs went out in one numbered-tag request.
  expect(mock.requests.some((r) => (r.prompt.match(/<p i="/g) ?? []).length > 1)).toBe(true);
  expect(storageErrors).toEqual([]);
});

test('selection translation streams into the floating panel and appears live in an open history panel', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  // Open the side panel first: the entry must arrive via liveQuery, not the initial query.
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await panel.getByRole('tab', { name: await msg(sw, 'tabHistory') }).click();
  await expect(panel.getByText(await msg(sw, 'historyEmpty'))).toBeVisible();

  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await page.locator('#p1').waitFor();
  await expect(page.locator('lt-translation')).toHaveCount(0);
  await page.locator('#p1').selectText();
  await page.locator('#p1').dispatchEvent('mouseup');
  const ui = page.locator('lite-translator-ui');
  await ui.getByRole('button', { name: await msg(sw, 'translateSelection') }).click();
  await expect(ui.getByText('[ZH] The quick brown fox')).toBeVisible();

  await expect(panel.getByText('[ZH] The quick brown fox')).toBeVisible();
});

test('selection ignores text inside inserted translations', async ({ context, sw, mock }) => {
  await seed(sw, mock, { alwaysSite: true });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  await page.locator('h1 lt-translation').waitFor();
  await page.locator('h1').selectText();
  await page.locator('h1').dispatchEvent('mouseup');
  const ui = page.locator('lite-translator-ui');
  await ui.getByRole('button', { name: await msg(sw, 'translateSelection') }).click();
  await expect(ui.getByText('[ZH] Lite Translator fixture page', { exact: true })).toBeVisible();
  expect(mock.requests.at(-1)?.prompt).toBe('Lite Translator fixture page');
});

test('quick translation compares engines in the side panel', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await panel.getByPlaceholder(await msg(sw, 'inputPlaceholder')).fill('Good morning');
  await panel.getByRole('button', { name: await msg(sw, 'translate'), exact: true }).click();
  await expect(panel.getByText('[ZH] Good morning')).toBeVisible();
});

test('quick translation keeps its own target language', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(panel.locator('#qt-target')).toHaveValue('zh-CN');
  await panel.locator('#qt-target').selectOption('ja');
  const general = () => sw.evaluate(async () => (await chrome.storage.sync.get('general')).general);
  await expect.poll(general).toMatchObject({ targetLang: 'zh-CN', quickTargetLang: 'ja' });
  await panel.reload();
  await expect(panel.locator('#qt-target')).toHaveValue('ja');
});

test('options page validates and tests an AI provider through the service worker', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByRole('tab', { name: await msg(sw, 'navEngines') }).click();
  await options.getByRole('button', { name: await msg(sw, 'addProvider') }).click();

  await options
    .getByRole('button', { name: await msg(sw, 'save'), exact: true })
    .last()
    .click();
  await expect(
    options.getByText(await msg(sw, 'errRequired'), { exact: true }).first(),
  ).toBeVisible();

  await options.getByLabel(await msg(sw, 'providerName'), { exact: true }).fill('Mock 2');
  await options.getByLabel(await msg(sw, 'baseUrl')).fill(mock.url + '/v1');
  await options.getByLabel(await msg(sw, 'models')).fill('mock-model');
  await options.getByRole('button', { name: await msg(sw, 'testConnection') }).click();
  await expect(
    options.getByText(new RegExp(escapeRe(await msg(sw, 'testOk', '[ZH] Hello, world.')))),
  ).toBeVisible();
});

test('popup quick translation works', async ({ context, sw, mock, extensionId }) => {
  await seed(sw, mock);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('tab', { name: await msg(sw, 'tabQuick') }).click();
  await popup.getByPlaceholder(await msg(sw, 'inputPlaceholder')).fill('Good night');
  await popup.getByRole('button', { name: await msg(sw, 'translate'), exact: true }).click();
  await expect(popup.getByText('[ZH] Good night')).toBeVisible();
});

test('options adds an auto-translate language through a dialog', async ({
  context,
  sw,
  extensionId,
}) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByRole('tab', { name: await msg(sw, 'navRules') }).click();
  await options
    .getByRole('button', { name: await msg(sw, 'add') })
    .last()
    .click();
  const dialog = options.getByRole('dialog', { name: await msg(sw, 'addLanguage') });
  await dialog.getByLabel(await msg(sw, 'addLanguage')).selectOption('ja');
  await dialog.getByRole('button', { name: await msg(sw, 'add') }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => sw.evaluate(async () => (await chrome.storage.sync.get('autoRules')).autoRules))
    .toMatchObject({ alwaysLanguages: ['ja'] });
});

test('theme setting overrides the system colour scheme', async ({ context, sw, extensionId }) => {
  const options = await context.newPage();
  await options.emulateMedia({ colorScheme: 'light' });
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(options.locator('html')).not.toHaveClass(/dark/);
  await sw.evaluate(() => chrome.storage.sync.set({ general: { theme: 'dark' } }));
  await expect(options.locator('html')).toHaveClass(/dark/);
});
