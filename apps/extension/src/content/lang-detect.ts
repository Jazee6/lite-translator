import { browser } from '#imports';
import { isSameLanguage, normalizeLang } from '@lite/core';

/** Detect a language with Chrome's built-in CLD (chrome.i18n.detectLanguage). */
async function detect(text: string): Promise<string | undefined> {
  try {
    const r = await browser.i18n.detectLanguage(text.slice(0, 2000));
    const top = r.languages[0];
    return r.isReliable && top ? top.language : undefined;
  } catch {
    return undefined;
  }
}

/** Page Source Language: CLD on a text sample, else the declared <html lang>. */
export async function detectPageLanguage(): Promise<string | undefined> {
  const sample = (document.title + '\n' + (document.body?.innerText ?? '')).slice(0, 3000);
  return (await detect(sample)) ?? normalizeLang(document.documentElement.lang);
}

/** Skip a Paragraph that is reliably already in the Target Language. */
export async function isAlreadyTarget(text: string, targetLang: string): Promise<boolean> {
  if (text.length < 20) return false;
  const lang = await detect(text);
  return !!lang && isSameLanguage(lang, targetLang);
}
