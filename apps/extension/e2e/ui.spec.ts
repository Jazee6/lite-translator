import type { Worker } from '@playwright/test';
import { AI_ENGINE, expect, msg, seed, test } from './fixtures';

const stored = (key: string) => (sw: Worker) =>
  sw.evaluate(async (k) => (await chrome.storage.sync.get(k))[k], key);
const general = stored('general');
const autoRules = stored('autoRules');

test('popup names and edits the site rule that covers a subdomain', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  await sw.evaluate(() =>
    chrome.storage.sync.set({
      autoRules: { alwaysSites: ['example.test'], neverSites: [], alwaysLanguages: [] },
    }),
  );
  await context.route('http://mail.example.test/', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<p>Hello from the mail subdomain.</p>' }),
  );
  const page = await context.newPage();
  await page.goto('http://mail.example.test/');
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.bringToFront();
  await popup.reload();

  const rule = popup.getByRole('group', {
    name: await msg(sw, 'autoTranslateSite', 'example.test'),
  });
  await expect(
    rule.getByRole('button', { name: await msg(sw, 'ruleAlways'), pressed: true }),
  ).toBeVisible();
  await rule.getByRole('button', { name: await msg(sw, 'ruleNever') }).click();
  await expect
    .poll(() => autoRules(sw))
    .toMatchObject({ alwaysSites: [], neverSites: ['example.test'] });

  // Without a rule of its own the row falls back to the current hostname.
  await rule.getByRole('button', { name: await msg(sw, 'ruleDefault') }).click();
  await expect(popup.getByText('mail.example.test')).toBeVisible();
  await expect.poll(() => autoRules(sw)).toMatchObject({ alwaysSites: [], neverSites: [] });
});

test('quick translation keeps its draft and the engines last compared', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  const popup = await context.newPage();
  const openQuick = async () => {
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.getByRole('tab', { name: await msg(sw, 'tabQuick') }).click();
  };
  await openQuick();
  const input = popup.getByPlaceholder(await msg(sw, 'inputPlaceholder'));
  const engines = popup.getByRole('button', { name: await msg(sw, 'enginesToCompare') });
  await input.fill('Half-typed text');
  await expect(engines).toHaveText('Mock / mock-model');
  await engines.click();
  await popup.getByRole('menuitemcheckbox', { name: await msg(sw, 'engineGoogleFree') }).click();
  await expect
    .poll(() => general(sw))
    .toMatchObject({ defaultEngineId: AI_ENGINE, quickEngineIds: [AI_ENGINE, 'google-free'] });

  await openQuick();
  await expect(input).toHaveValue('Half-typed text');
  await expect(engines).toHaveText(await msg(sw, 'engineCount', '2'));

  // An engine that no longer exists is dropped; with none left the Default Engine is used.
  await sw.evaluate(async () => {
    const { general: g } = await chrome.storage.sync.get('general');
    await chrome.storage.sync.set({ general: { ...(g as object), quickEngineIds: ['ai:gone/x'] } });
  });
  await openQuick();
  await expect(engines).toHaveText('Mock / mock-model');
});

test('history folds long entries and sends an original back to Quick Translation', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 700 });
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  const long = 'A sentence that repeats until it no longer fits. '.repeat(12).trim();
  const input = panel.getByPlaceholder(await msg(sw, 'inputPlaceholder'));
  await input.fill(long);
  await panel.getByRole('button', { name: await msg(sw, 'translate'), exact: true }).click();
  await expect(panel.getByText('[ZH] A sentence')).toBeVisible();
  await input.fill('');

  await panel.getByRole('tab', { name: await msg(sw, 'tabHistory') }).click();
  await expect(panel.getByRole('heading', { name: await msg(sw, 'today') })).toBeVisible();
  const translation = panel.getByText('[ZH] A sentence');
  const folded = (await translation.boundingBox())!.height;
  await panel.getByRole('button', { name: await msg(sw, 'expand') }).click();
  await expect(panel.getByRole('button', { name: await msg(sw, 'collapse') })).toBeVisible();
  expect((await translation.boundingBox())!.height).toBeGreaterThan(folded);

  await panel.getByRole('button', { name: await msg(sw, 'translateAgain') }).click();
  await expect(input).toHaveValue(long);
});

test('selection panel opens at the text and switches engine for one selection only', async ({
  context,
  sw,
  mock,
}) => {
  await seed(sw, mock);
  await sw.evaluate(async () => {
    const { 'provider:mock': p } = await chrome.storage.sync.get('provider:mock');
    await chrome.storage.sync.set({
      'provider:mock': { ...(p as object), models: ['mock-model', 'mock-large'] },
    });
  });
  const page = await context.newPage();
  await page.goto(mock.url + '/page');
  // A block selected as a whole, as by a triple click: its box is far wider than its text.
  await page.evaluate(() => {
    const div = document.createElement('div');
    div.id = 'wide';
    div.innerHTML = '<p>Short text</p>';
    document.body.append(div);
  });
  const ui = page.locator('lite-translator-ui');
  const open = async () => {
    await page.locator('#wide').selectText();
    await page.locator('#wide').dispatchEvent('mouseup');
    const button = ui.getByRole('button', { name: await msg(sw, 'translateSelection') });
    await expect(button).toBeVisible();
    expect((await button.boundingBox())!.x).toBeLessThan(200);
    await button.click();
    await expect(ui.getByText('[ZH] Short text')).toBeVisible();
  };
  await open();
  const engine = ui.getByLabel(await msg(sw, 'engine'));
  await expect(engine).toHaveValue(AI_ENGINE);
  const before = mock.requests.length;
  await engine.selectOption({ label: 'Mock / mock-large' });
  await expect.poll(() => mock.requests.length).toBeGreaterThan(before);
  await expect(ui.getByText('[ZH] Short text')).toBeVisible();
  expect(await general(sw)).toMatchObject({ defaultEngineId: AI_ENGINE });

  await ui.getByRole('button', { name: await msg(sw, 'close') }).click();
  await open();
  await expect(engine).toHaveValue(AI_ENGINE);
});

test('options apply at once and show each site rule in one list', async ({
  context,
  sw,
  mock,
  extensionId,
}) => {
  await seed(sw, mock);
  await sw.evaluate(() =>
    chrome.storage.sync.set({
      autoRules: { alwaysSites: ['a.test', 'b.test'], neverSites: ['b.test'], alwaysLanguages: [] },
    }),
  );
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  const style = options.getByLabel(await msg(sw, 'translationStyle'));
  await style.selectOption('underline');
  await expect.poll(() => general(sw)).toMatchObject({ translationStyle: 'underline' });
  await expect(options.locator('lt-translation')).toHaveCSS('text-decoration-style', 'dashed');
  await options.getByLabel(await msg(sw, 'displayMode')).selectOption('translation-only');
  await expect(style).toBeDisabled();

  await options.getByRole('tab', { name: await msg(sw, 'navRules') }).click();
  // Stored in both lists: "never" wins, as when a page is evaluated.
  const b = options.getByLabel(await msg(sw, 'autoTranslateSite', 'b.test'));
  await expect(b).toHaveValue('never');
  await b.selectOption('always');
  await expect
    .poll(() => autoRules(sw))
    .toMatchObject({ alwaysSites: ['a.test', 'b.test'], neverSites: [] });
});
