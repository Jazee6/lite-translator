import { browser } from '#imports';
import { evaluateAutoTranslate } from '@lite/core';
import { createAiEngine } from '@lite/engines';
import { listEngineInfos } from '../engine-catalog';
import { t } from '../i18n';
import { onMessage, sendMessage } from '../messaging';
import { lockStorageToTrustedContexts } from '../platform/storage-access';
import { getAutoRules, getGeneral, watchAutoRules, watchGeneral } from '../settings';
import { listenForTranslatePorts } from './scheduler';

const togglePage = (tabId: number) =>
  void sendMessage('togglePage', undefined, tabId).catch(() => {});

const MENU_ID = 'toggle-page';
const menuTitle = (active: boolean) => t(active ? 'showOriginal' : 'translatePage');

/** Chrome cannot change a menu as it opens, so keep its title in step with the active tab. */
const setMenuTitle = (active: boolean) =>
  void browser.contextMenus.update(MENU_ID, { title: menuTitle(active) }).catch(() => {});

async function syncMenuTitle(tabId: number) {
  try {
    const state = await sendMessage('getPageState', undefined, tabId);
    setMenuTitle(state.status !== 'idle');
  } catch {
    setMenuTitle(false);
  }
}

/** Content scripts cannot read storage, so push setting changes to every open tab. */
async function broadcastConfigChanged() {
  const tabs = await browser.tabs.query({});
  for (const tab of tabs)
    if (tab.id !== undefined) void sendMessage('configChanged', undefined, tab.id).catch(() => {});
}

export function startBackground() {
  void lockStorageToTrustedContexts();
  listenForTranslatePorts();

  onMessage('getContentConfig', async ({ data }) => {
    const [general, rules] = await Promise.all([getGeneral(), getAutoRules()]);
    return {
      targetLang: general.targetLang,
      defaultEngineId: general.defaultEngineId,
      displayMode: general.displayMode,
      translationStyle: general.translationStyle,
      selectionTrigger: general.selectionTrigger,
      theme: general.theme,
      autoDecision: evaluateAutoTranslate(rules, data),
    };
  });

  onMessage('listEngines', () => listEngineInfos());

  watchGeneral(() => void broadcastConfigChanged());
  watchAutoRules(() => void broadcastConfigChanged());

  onMessage('testProvider', async ({ data, sender }) => {
    // Only extension pages (not content scripts) may ask the worker to call an arbitrary endpoint.
    if (!sender.url?.startsWith(browser.runtime.getURL('/')))
      return { ok: false, message: 'forbidden' };
    try {
      const engine = createAiEngine(data.provider, data.model);
      let text = '';
      for await (const ev of engine.translate({
        items: [{ id: 't', text: 'Hello, world.' }],
        targetLang: data.targetLang,
        signal: AbortSignal.timeout(30_000),
      })) {
        if (ev.type === 'done') text = ev.text;
        if (ev.type === 'error') throw ev.error;
      }
      return { ok: true, text };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  });

  onMessage('openSidePanel', async ({ sender }) => {
    const tabId = sender.tab?.id;
    const windowId = sender.tab?.windowId;
    if (tabId !== undefined) await browser.sidePanel.open({ tabId });
    else if (windowId !== undefined) await browser.sidePanel.open({ windowId });
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command === 'toggle-page' && tab?.id !== undefined) togglePage(tab.id);
  });

  browser.runtime.onInstalled.addListener(() => {
    void browser.contextMenus
      .removeAll()
      .then(() =>
        browser.contextMenus.create({ id: MENU_ID, title: menuTitle(false), contexts: ['page'] }),
      );
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU_ID && tab?.id !== undefined) togglePage(tab.id);
  });
  onMessage('pageActiveChanged', ({ data, sender }) => {
    if (sender.tab?.active) setMenuTitle(data);
  });
  browser.tabs.onActivated.addListener(({ tabId }) => void syncMenuTitle(tabId));
  browser.tabs.onUpdated.addListener((_tabId, change, tab) => {
    if (change.status === 'loading' && tab.active) setMenuTitle(false);
  });
  browser.windows.onFocusChanged.addListener(async (windowId) => {
    if (windowId === browser.windows.WINDOW_ID_NONE) return;
    const [tab] = await browser.tabs.query({ active: true, windowId });
    if (tab?.id !== undefined) void syncMenuTitle(tab.id);
  });

  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
}
