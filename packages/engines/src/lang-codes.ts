import { normalizeLang } from '@lite/core';

/** Microsoft Translator / Azure codes (zh-Hans, zh-Hant, …). */
export function microsoftLang(code: string | undefined): string {
  const n = normalizeLang(code);
  if (!n) return '';
  if (n === 'no') return 'nb';
  return n;
}

/** Google Translate codes (zh-CN, zh-TW, …). */
export function googleLang(code: string | undefined): string {
  const n = normalizeLang(code);
  if (!n) return 'auto';
  if (n === 'zh-Hans') return 'zh-CN';
  if (n === 'zh-Hant') return 'zh-TW';
  if (n === 'he') return 'iw';
  return n;
}

/** Chrome Translator API codes (zh, zh-Hant, …). */
export function builtinLang(code: string | undefined): string | undefined {
  const n = normalizeLang(code);
  if (n === 'zh-Hans') return 'zh';
  return n;
}
