/** BCP 47 helpers used for Source Language / Target Language comparisons. */

/** Deprecated or macrolanguage primary subtags. */
const ALIASES: Record<string, string> = {
  iw: 'he',
  in: 'id',
  nb: 'no',
};

/** Normalise to a comparable code: primary subtag, except Chinese keeps its script. */
export function normalizeLang(code: string | undefined | null): string | undefined {
  if (!code) return undefined;
  const lower = code.trim().replace(/_/g, '-').toLowerCase();
  if (!lower || lower === 'und') return undefined;
  const primary = lower.split('-')[0] ?? lower;
  if (primary === 'zh') {
    if (/-(hant|tw|hk|mo)(-|$)/.test(lower)) return 'zh-Hant';
    return 'zh-Hans';
  }
  return ALIASES[primary] ?? primary;
}

export function isSameLanguage(
  a: string | undefined | null,
  b: string | undefined | null,
): boolean {
  const na = normalizeLang(a);
  const nb = normalizeLang(b);
  return !!na && na === nb;
}

/** English display name for prompts, e.g. "Simplified Chinese". */
export function languageName(code: string): string {
  const n = normalizeLang(code) ?? code;
  if (n === 'zh-Hans') return 'Simplified Chinese';
  if (n === 'zh-Hant') return 'Traditional Chinese';
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(n) ?? n;
  } catch {
    return n;
  }
}
