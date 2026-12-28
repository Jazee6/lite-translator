import { defineExtensionMessaging } from '@webext-core/messaging';
import type { AutoTranslateDecision } from '@lite/core';
import type { EngineInfo } from './engine-catalog';
import type {
  DisplayMode,
  ProviderSetting,
  SelectionTrigger,
  Theme,
  TranslationStyle,
} from './settings';

export interface ContentConfig {
  targetLang: string;
  defaultEngineId: string;
  displayMode: DisplayMode;
  translationStyle: TranslationStyle;
  selectionTrigger: SelectionTrigger;
  theme: Theme;
  autoDecision: AutoTranslateDecision;
}

export type PageStatus = 'idle' | 'translating' | 'translated';

export interface PageState {
  status: PageStatus;
  displayMode: DisplayMode;
  sourceLang?: string;
  engineId?: string;
  done: number;
  failed: number;
  total: number;
  fallback?: { from: string; to: string };
  builtinNeedsDownload?: boolean;
  /** Source Language of the pack the Built-in Engine lacks. */
  builtinSourceLang?: string;
}

/**
 * Request/response messages. Runtime messages (content → service worker) carry no secrets;
 * tab messages (popup/service worker → content) drive the Page Translation of one tab.
 */
interface ProtocolMap {
  getContentConfig(data: { hostname: string; sourceLang?: string }): ContentConfig;
  /** Ids and names only: content scripts cannot read storage, and must not see keys. */
  listEngines(): EngineInfo[];
  openSidePanel(): void;
  /** Content → service worker: the page left or entered the idle state (context menu title). */
  pageActiveChanged(active: boolean): void;
  /** Extension pages only: try a provider form before saving it. */
  testProvider(data: {
    provider: ProviderSetting;
    model: string;
    targetLang: string;
  }): { ok: true; text: string } | { ok: false; message: string };
  // → content script (sent with a tabId)
  togglePage(data: { engineId?: string } | undefined): PageState;
  restartPage(data: { engineId?: string }): PageState;
  getPageState(): PageState;
  setDisplayMode(mode: DisplayMode): PageState;
  /** Settings changed; the content script re-reads its ContentConfig. */
  configChanged(): void;
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>();
