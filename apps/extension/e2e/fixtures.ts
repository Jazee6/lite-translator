import { chromium, test as base, type BrowserContext, type Worker } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startMockAi, type MockAi } from './mock-ai';

const EXTENSION = resolve(import.meta.dirname, '../.output/chrome-mv3');
export const PROVIDER_ID = 'mock';
export const MODEL = 'mock-model';
export const AI_ENGINE = `ai:${PROVIDER_ID}/${MODEL}`;

interface Fixtures {
  mock: MockAi;
  context: BrowserContext;
  sw: Worker;
  extensionId: string;
  storageErrors: string[];
}

export const test = base.extend<Fixtures>({
  // oxlint-disable-next-line no-empty-pattern
  mock: async ({}, use) => {
    const mock = await startMockAi();
    await use(mock);
    await mock.close();
  },
  // oxlint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern
  storageErrors: async ({}, use) => use([]),
  context: async ({ storageErrors }, use) => {
    const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'lt-e2e-')), {
      channel: 'chromium',
      headless: true,
      locale: 'en-US',
      args: [
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
        '--lang=en-US',
        '--disable-features=DisableLoadExtensionCommandLineSwitch',
      ],
    });
    context.on('console', (m) => {
      if (/Access to storage is not allowed/.test(m.text())) storageErrors.push(m.text());
    });
    await use(context);
    await context.close();
  },
  sw: async ({ context }, use) => {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(sw);
  },
  extensionId: async ({ sw }, use) => use(new URL(sw.url()).host),
});

/** Seed storage like a user who configured a provider and an always-translate rule. */
export async function seed(sw: Worker, mock: MockAi, opts: { alwaysSite?: boolean } = {}) {
  await sw.evaluate(
    async ({ baseURL, providerId, model, engine, alwaysSite }) => {
      await chrome.storage.sync.set({
        general: { targetLang: 'zh-CN', defaultEngineId: engine, selectionTrigger: 'button' },
        providerIds: [providerId],
        [`provider:${providerId}`]: {
          id: providerId,
          name: 'Mock',
          protocol: 'openai-compatible',
          baseURL,
          apiKey: 'test',
          models: [model],
        },
        autoRules: {
          alwaysSites: alwaysSite ? ['127.0.0.1'] : [],
          neverSites: [],
          alwaysLanguages: [],
        },
      });
    },
    {
      baseURL: mock.url + '/v1',
      providerId: PROVIDER_ID,
      model: MODEL,
      engine: AI_ENGINE,
      alwaysSite: opts.alwaysSite ?? false,
    },
  );
}

/** UI strings in whatever locale the browser picked (macOS ignores --lang for extensions). */
export function msg(sw: Worker, key: string, subs?: string | string[]): Promise<string> {
  return sw.evaluate(([k, s]) => chrome.i18n.getMessage(k as string, s), [key, subs] as const);
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export { expect } from '@playwright/test';
