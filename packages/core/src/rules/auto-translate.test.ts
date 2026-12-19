import { expect, it } from 'bun:test';
import { evaluateAutoTranslate, siteMatches } from './auto-translate.ts';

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
