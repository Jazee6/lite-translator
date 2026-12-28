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

export type SiteRule = 'always' | 'never';
export interface SiteRuleEntry {
  site: string;
  rule: SiteRule;
}

const sameSite = (a: string, b: string) =>
  a.trim().toLowerCase().replace(/^\*\./, '') === b.trim().toLowerCase().replace(/^\*\./, '');

/** One entry per site, by name; a site stored in both lists counts as "never", as in evaluation. */
export function listSiteRules(rules: AutoTranslateRules): SiteRuleEntry[] {
  const entries: SiteRuleEntry[] = [];
  for (const rule of ['never', 'always'] as const)
    for (const site of rule === 'never' ? rules.neverSites : rules.alwaysSites)
      if (!entries.some((e) => sameSite(e.site, site))) entries.push({ site, rule });
  return entries.toSorted((a, b) => a.site.localeCompare(b.site));
}

/** The stored site rule that decides for this hostname: "never" first, then the closest site. */
export function matchSiteRule(
  rules: AutoTranslateRules,
  hostname: string,
): SiteRuleEntry | undefined {
  const matches = listSiteRules(rules)
    .filter((e) => siteMatches(hostname, e.site))
    .toSorted((a, b) => b.site.length - a.site.length);
  return matches.find((e) => e.rule === 'never') ?? matches[0];
}

/** Set or, without a rule, remove the rule of exactly this site. */
export function setSiteRule(
  rules: AutoTranslateRules,
  site: string,
  rule: SiteRule | undefined,
): AutoTranslateRules {
  const without = (list: string[]) => list.filter((s) => !sameSite(s, site));
  const next = {
    ...rules,
    alwaysSites: without(rules.alwaysSites),
    neverSites: without(rules.neverSites),
  };
  if (rule === 'always') next.alwaysSites.push(site);
  if (rule === 'never') next.neverSites.push(site);
  return next;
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
