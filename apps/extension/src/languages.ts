import { normalizeLang } from '@lite/core';
import { uiLanguage } from './i18n';

/** Target Language choices offered in the UI (codes as stored in settings). */
export const LANGUAGE_CODES = [
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'it',
  'pt',
  'ru',
  'ar',
  'hi',
  'th',
  'vi',
  'id',
  'ms',
  'tr',
  'pl',
  'nl',
  'uk',
  'cs',
  'sv',
  'da',
  'fi',
  'el',
  'he',
  'hu',
  'ro',
  'bg',
] as const;

export function languageLabel(code: string): string {
  const n = normalizeLang(code) ?? code;
  try {
    return new Intl.DisplayNames([uiLanguage()], { type: 'language' }).of(n) ?? code;
  } catch {
    return code;
  }
}

export function defaultTargetLanguage(): string {
  const ui = normalizeLang(uiLanguage());
  if (ui === 'zh-Hans') return 'zh-CN';
  if (ui === 'zh-Hant') return 'zh-TW';
  // Only offer a default the language selects can show.
  return (LANGUAGE_CODES as readonly string[]).find((c) => c === ui) ?? 'en';
}
