import { browser } from '#imports';

/** Translate a message key from public/_locales; falls back to the key itself. */
export function t(key: string, subs?: string | string[]): string {
  // getMessage is typed against generated keys; keys are validated by the locale files instead.
  const getMessage = (k: string, s?: string | string[]) =>
    browser.i18n.getMessage(k as Parameters<typeof browser.i18n.getMessage>[0], s);
  return getMessage(key, subs) || key;
}

export function uiLanguage(): string {
  return browser.i18n.getUILanguage();
}
