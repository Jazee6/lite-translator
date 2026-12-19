import { expect, it } from 'bun:test';
import { isSameLanguage, languageName, normalizeLang } from './lang.ts';

it('normalizes BCP 47 codes', () => {
  expect(normalizeLang('en-US')).toBe('en');
  expect(normalizeLang('zh_CN')).toBe('zh-Hans');
  expect(normalizeLang('zh-TW')).toBe('zh-Hant');
  expect(normalizeLang('zh-Hant-HK')).toBe('zh-Hant');
  expect(normalizeLang('zh')).toBe('zh-Hans');
  expect(normalizeLang('zh-SG')).toBe('zh-Hans');
  expect(normalizeLang('zh-MO')).toBe('zh-Hant');
  expect(normalizeLang('iw-IL')).toBe('he');
  expect(normalizeLang('nb-NO')).toBe('no');
  expect(normalizeLang('und')).toBeUndefined();
  expect(normalizeLang('')).toBeUndefined();
});

it('compares languages', () => {
  expect(isSameLanguage('en-GB', 'en')).toBe(true);
  expect(isSameLanguage('zh-CN', 'zh-TW')).toBe(false);
  expect(isSameLanguage(undefined, 'en')).toBe(false);
});

it('names languages in English', () => {
  expect(languageName('zh-CN')).toBe('Simplified Chinese');
  expect(languageName('ja')).toBe('Japanese');
});
