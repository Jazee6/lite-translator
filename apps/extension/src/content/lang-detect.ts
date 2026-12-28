import { browser } from '#imports';
import { normalizeLang } from '@lite/core';

/** Detect a language with Chrome's built-in CLD (chrome.i18n.detectLanguage). */
async function detect(text: string, { guess = false } = {}): Promise<string | undefined> {
  try {
    const r = await browser.i18n.detectLanguage(text.slice(0, 2000));
    const top = r.languages[0];
    return top && (r.isReliable || guess) ? top.language : undefined;
  } catch {
    return undefined;
  }
}

/** Page Source Language: CLD on a text sample, else the declared <html lang>. */
export async function detectPageLanguage(): Promise<string | undefined> {
  const sample = (document.title + '\n' + (document.body?.innerText ?? '')).slice(0, 3000);
  return (await detect(sample)) ?? normalizeLang(document.documentElement.lang);
}

/** Source Language of one Paragraph; undefined when it is too short to tell reliably. */
export async function detectParagraphLanguage(text: string): Promise<string | undefined> {
  return text.length < 20 ? undefined : normalizeLang(await detect(text));
}

/** The likeliest Source Language, however unsure: good enough to back up what the page suggests. */
export async function guessParagraphLanguage(text: string): Promise<string | undefined> {
  return normalizeLang(await detect(text, { guess: true }));
}
