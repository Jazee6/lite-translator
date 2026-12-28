import { expect, it } from 'bun:test';
import {
  evaluateAutoTranslate,
  listSiteRules,
  matchSiteRule,
  setSiteRule,
  siteMatches,
} from './auto-translate.ts';

it('matches sites including subdomains', () => {
  expect(siteMatches('www.example.com', 'example.com')).toBe(true);
  expect(siteMatches('example.com', '*.example.com')).toBe(true);
  expect(siteMatches('notexample.com', 'example.com')).toBe(false);
});

it('applies never > always site > always language', () => {
  const rules = {
    alwaysSites: ['news.com'],
    neverSites: ['bank.news.com'],
    alwaysLanguages: ['ja'],
  };
  expect(evaluateAutoTranslate(rules, { hostname: 'bank.news.com', sourceLang: 'ja' })).toBe(
    'never',
  );
  expect(evaluateAutoTranslate(rules, { hostname: 'www.news.com' })).toBe('always');
  expect(evaluateAutoTranslate(rules, { hostname: 'x.jp', sourceLang: 'ja-JP' })).toBe('always');
  expect(evaluateAutoTranslate(rules, { hostname: 'x.de', sourceLang: 'de' })).toBe('manual');
});

it('finds and edits the site rule that decides for a hostname', () => {
  const rules = {
    alwaysSites: ['example.com', 'news.com'],
    neverSites: ['*.news.com'],
    alwaysLanguages: ['ja'],
  };
  expect(listSiteRules(rules)).toEqual([
    { site: '*.news.com', rule: 'never' },
    { site: 'example.com', rule: 'always' },
  ]);
  expect(matchSiteRule(rules, 'mail.example.com')).toEqual({ site: 'example.com', rule: 'always' });
  expect(matchSiteRule(rules, 'other.org')).toBeUndefined();

  const never = setSiteRule(rules, 'example.com', 'never');
  expect(never.alwaysSites).toEqual(['news.com']);
  expect(evaluateAutoTranslate(never, { hostname: 'mail.example.com' })).toBe('never');
  // Clearing a site drops it from both lists, whichever way it was written.
  expect(setSiteRule(rules, 'news.com', undefined)).toEqual({
    alwaysSites: ['example.com'],
    neverSites: [],
    alwaysLanguages: ['ja'],
  });
});
