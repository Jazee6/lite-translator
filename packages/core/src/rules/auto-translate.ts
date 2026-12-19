import { normalizeLang } from '../lang/lang.ts';

export interface AutoTranslateRules {
  alwaysSites: string[];
  neverSites: string[];
  alwaysLanguages: string[];
}

export type AutoTranslateDecision = 'never' | 'always' | 'manual';

export const emptyRules = (): AutoTranslateRules => ({
  alwaysSites: [],
  neverSites: [],
  alwaysLanguages: [],
});

/** "example.com" matches example.com and any subdomain of it. */
export function siteMatches(hostname: string, site: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  const s = site.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
  return !!s && (h === s || h.endsWith('.' + s));
}

export function evaluateAutoTranslate(
  rules: AutoTranslateRules,
  page: { hostname: string; sourceLang?: string },
): AutoTranslateDecision {
  if (rules.neverSites.some((s) => siteMatches(page.hostname, s))) return 'never';
  if (rules.alwaysSites.some((s) => siteMatches(page.hostname, s))) return 'always';
  const lang = normalizeLang(page.sourceLang);
  if (lang && rules.alwaysLanguages.some((l) => normalizeLang(l) === lang)) return 'always';
  return 'manual';
}
