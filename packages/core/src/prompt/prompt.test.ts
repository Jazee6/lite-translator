import { expect, it } from 'bun:test';
import { buildInstructions, relevantTerms } from './prompt.ts';

it('keeps only terms that occur in the texts', () => {
  const terms = [
    { source: 'Service Worker', target: '服务工作线程' },
    { source: 'Offscreen', target: '离屏文档' },
  ];
  expect(relevantTerms(terms, ['A service worker runs'])).toEqual(terms.slice(0, 1));
});

it('matches terms against plain text, ignoring placeholders and escaping', () => {
  const terms = [
    { source: 'AT&T', target: 'AT&T' },
    { source: 'OpenAI', target: 'OpenAI' },
  ];
  expect(relevantTerms(terms, ['Call AT&amp;T now', 'by <a1>Open</a1>AI'])).toEqual(terms);
});

it('builds batch instructions with context, terms and custom prompt', () => {
  const s = buildInstructions({
    mode: 'batch',
    targetLang: 'zh-CN',
    pageContext: { title: 'Docs', siteName: 'MDN' },
    terms: [{ source: 'Worker', target: '工作线程' }],
    customPrompt: 'Be concise.',
  });
  expect(s).toContain('into Simplified Chinese');
  expect(s).toContain('<p i="N">');
  expect(s).toContain('- Title: Docs');
  expect(s).toContain('- Worker → 工作线程');
  expect(s.trim().endsWith('Be concise.')).toBe(true);
});

it('omits the batch protocol for single mode', () => {
  expect(buildInstructions({ mode: 'single', targetLang: 'en' })).not.toContain('<p i="N">');
});
