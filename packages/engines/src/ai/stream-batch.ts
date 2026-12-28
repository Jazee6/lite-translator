import {
  buildInstructions,
  EngineError,
  relevantTerms,
  serializeBatch,
  TagStreamParser,
  type TranslateEvent,
  type TranslateItem,
  type TranslateRequest,
} from '@lite/core';
import { toEngineError } from '../http.ts';

/** Runs one model call and yields text chunks; throws EngineError on provider failure. */
export type TextStreamRunner = (
  instructions: string,
  prompt: string,
  signal: AbortSignal,
) => AsyncIterable<string>;

/**
 * AI translation flow shared by all protocols:
 * - one item: plain streaming, emitting deltas then done;
 * - several items: numbered tag protocol, emitting done per closed paragraph, then retrying
 *   missing paragraphs once each in single mode (ADR-0003).
 */
export async function* translateWithModel(
  req: TranslateRequest,
  run: TextStreamRunner,
): AsyncIterable<TranslateEvent> {
  const terms = relevantTerms(
    req.terms,
    req.items.map((i) => i.text),
  );
  const base = {
    targetLang: req.targetLang,
    sourceLang: req.sourceLang,
    pageContext: req.pageContext,
    customPrompt: req.customPrompt,
  };

  const single = async function* (item: TranslateItem): AsyncIterable<TranslateEvent> {
    const instructions = buildInstructions({
      ...base,
      mode: 'single',
      terms: relevantTerms(terms, [item.text]),
    });
    let text = '';
    for await (const chunk of run(instructions, item.text, req.signal)) {
      text += chunk;
      yield { type: 'delta', id: item.id, text: chunk };
    }
    const trimmed = text.trim();
    if (!trimmed)
      yield {
        type: 'error',
        id: item.id,
        error: new EngineError('bad-response', 'Empty translation'),
      };
    else yield { type: 'done', id: item.id, text: trimmed };
  };

  const first = req.items[0];
  if (req.items.length === 1 && first) {
    yield* single(first);
    return;
  }

  const { text, ids } = serializeBatch(req.items);
  const parser = new TagStreamParser(ids);
  const instructions = buildInstructions({ ...base, mode: 'batch', terms });
  let complete = true;
  try {
    for await (const chunk of run(instructions, text, req.signal)) {
      for (const p of parser.push(chunk)) yield { type: 'done', id: p.id, text: p.text };
    }
  } catch (e) {
    // Keep what arrived whole; the rest is missing and gets its own request below.
    if (toEngineError(e).code !== 'truncated') throw e;
    complete = false;
  }
  const { paragraphs, missing } = parser.end(complete);
  for (const p of paragraphs) yield { type: 'done', id: p.id, text: p.text };

  for (const id of missing) {
    const item = req.items.find((i) => i.id === id);
    if (!item) continue;
    try {
      for await (const ev of single(item)) if (ev.type !== 'delta') yield ev;
    } catch (e) {
      const error = toEngineError(e);
      if (error.code === 'aborted') throw error;
      yield { type: 'error', id, error };
    }
  }
}
