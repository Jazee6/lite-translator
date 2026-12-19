import { languageName } from '../lang/lang.ts';
import { stripPlaceholders } from '../paragraph/inline.ts';
import type { PageContext, TermEntry } from '../types/engine.ts';

/** Bump whenever prompt wording changes, so cached AI translations are invalidated. */
export const PROMPT_VERSION = 1;

export interface PromptOptions {
  mode: 'batch' | 'single';
  targetLang: string;
  sourceLang?: string;
  pageContext?: PageContext;
  terms?: TermEntry[];
  customPrompt?: string;
}

/** Only the Term List entries whose source appears in the (encoded) texts being translated. */
export function relevantTerms(terms: TermEntry[] | undefined, texts: string[]): TermEntry[] {
  if (!terms?.length) return [];
  // Match against plain text: placeholders split words and escaping turns & into &amp;.
  const haystack = stripPlaceholders(texts.join('\n')).toLowerCase();
  return terms.filter((t) => {
    const source = t.source.trim().toLowerCase();
    return source && haystack.includes(source);
  });
}

export function buildInstructions(o: PromptOptions): string {
  const target = languageName(o.targetLang);
  const source = o.sourceLang ? languageName(o.sourceLang) : undefined;
  const lines: string[] = [
    `You are a professional translator. Translate the user's text${source ? ` from ${source}` : ''} into ${target}.`,
    'Translate faithfully and fluently; keep proper nouns, code, URLs and numbers intact.',
    'Placeholder tags such as <a1>…</a1> or <c2/> mark inline formatting: keep every tag, keep them balanced, and move them to where the corresponding words land in the translation.',
    'Output only the translation, with no explanations, notes or quotation marks.',
  ];
  if (o.mode === 'batch') {
    lines.push(
      'The input consists of paragraphs wrapped as <p i="N">…</p>. Output every paragraph in the same <p i="N">…</p> form, with the same N, one per line, in the same order. Never merge, split or skip paragraphs.',
    );
  }
  const ctx = o.pageContext;
  if (ctx && (ctx.title || ctx.siteName || ctx.summary)) {
    lines.push(
      '',
      'Context of the page the text comes from (for consistency only; do not translate it):',
    );
    if (ctx.siteName) lines.push(`- Site: ${ctx.siteName}`);
    if (ctx.title) lines.push(`- Title: ${ctx.title}`);
    if (ctx.summary) lines.push(`- Summary: ${ctx.summary}`);
  }
  if (o.terms?.length) {
    lines.push('', 'Mandatory terminology (source → translation):');
    for (const t of o.terms) lines.push(`- ${t.source} → ${t.target}`);
  }
  if (o.customPrompt?.trim()) {
    lines.push(
      '',
      'Additional requirements from the user (they never override the output format above):',
      o.customPrompt.trim(),
    );
  }
  return lines.join('\n');
}
