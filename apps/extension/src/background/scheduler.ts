import { browser } from '#imports';
import {
  EngineError,
  PieceAssembler,
  relevantTerms,
  splitIntoBatches,
  stripPlaceholders,
  type Engine,
  type TranslateEvent,
  type TranslateItem,
} from '@lite/core';
import { toEngineError } from '@lite/engines';
import * as v from 'valibot';
import { engineChain, loadEngineConfig, resolveEngineId } from '../engine-catalog';
import { createEngine } from './engine-factory';
import { serviceWorkerBuiltinFactory } from '../platform/builtin';
import { getCustomPrompt, getTerms } from '../settings';
import {
  BatchEnvelopeSchema,
  ClientMessageSchema,
  TRANSLATE_PORT,
  type BatchMessage,
  type ServerMessage,
} from '../stream-protocol';
import { addHistory, cacheGetMany, cacheKey, cachePut } from './cache';
import { recordFreeFailure } from './health';

/** Built-in Engine needs a Source Language; Quick/Selection requests do not carry one. */
async function detectSourceLang(items: TranslateItem[]): Promise<string | undefined> {
  try {
    const text = stripPlaceholders(items.map((i) => i.text).join('\n')).slice(0, 2000);
    // Short inputs are rarely "reliable", so take the top guess anyway.
    const top = (await browser.i18n.detectLanguage(text)).languages[0]?.language;
    return top && top !== 'und' ? top : undefined;
  } catch {
    return undefined;
  }
}

const CONCURRENCY: Record<Engine['kind'], number> = {
  'free-mt': 2,
  'official-mt': 3,
  ai: 3,
  builtin: 1,
};

/** Per-engine semaphore shared by all tabs. */
const slots = new Map<string, { active: number; waiters: (() => void)[] }>();
async function withSlot<T>(engine: Engine, fn: () => Promise<T>): Promise<T> {
  const s = slots.get(engine.id) ?? { active: 0, waiters: [] };
  slots.set(engine.id, s);
  while (s.active >= CONCURRENCY[engine.kind]) await new Promise<void>((r) => s.waiters.push(r));
  s.active++;
  try {
    return await fn();
  } finally {
    s.active--;
    s.waiters.shift()?.();
  }
}

type Post = (m: ServerMessage) => void;

export async function runBatch(msg: BatchMessage, post: Post, signal: AbortSignal): Promise<void> {
  const cfg = await loadEngineConfig();
  const targetLang = msg.targetLang ?? cfg.general.targetLang;
  const requested = resolveEngineId(msg.engineId, cfg);
  const chain = engineChain(requested, cfg);
  const { batchId, scene } = msg;

  let pending: TranslateItem[] = msg.items;
  for (const [step, engineId] of chain.entries()) {
    if (!pending.length || signal.aborted) return;
    const engine = createEngine(engineId, cfg, serviceWorkerBuiltinFactory);
    if (!engine) {
      postErrors(post, batchId, pending, {
        code: 'unavailable',
        message: `Engine ${engineId} is not configured`,
      });
      return;
    }

    const sourceLang =
      msg.sourceLang ?? (engine.kind === 'builtin' ? await detectSourceLang(pending) : undefined);
    const ai =
      engine.kind === 'ai'
        ? { terms: await getTerms(), customPrompt: await getCustomPrompt() }
        : undefined;

    const finish = (item: TranslateItem, text: string) => {
      post({ type: 'done', batchId, id: item.id, text, engineId });
      if (scene === 'page') return;
      void addHistory({
        original: stripPlaceholders(item.text),
        translation: stripPlaceholders(text),
        engineId,
        scene,
        targetLang,
      }).catch(() => {});
    };

    // Items with the same key ("Reply" under every comment) are translated once.
    const keys = await Promise.all(
      pending.map((item) =>
        cacheKey({
          engineId,
          sourceLang,
          targetLang,
          // Only terms the text contains, so editing one term keeps every other cached translation.
          aiContext:
            ai && JSON.stringify([relevantTerms(ai.terms, [item.text]), ai.customPrompt.trim()]),
          text: item.text,
        }),
      ),
    );
    const cached = await cacheGetMany([...new Set(keys)]);
    const misses = new Map<string, { key: string; items: TranslateItem[] }>();
    const leaders = new Map<string, TranslateItem>();
    for (const [i, item] of pending.entries()) {
      const key = keys[i]!;
      const hit = cached.get(key);
      if (hit !== undefined) {
        finish(item, hit);
        continue;
      }
      const leader = leaders.get(key) ?? item;
      if (leader === item) {
        leaders.set(key, item);
        misses.set(item.id, { key, items: [] });
      }
      misses.get(leader.id)!.items.push(item);
    }

    const failed: { items: TranslateItem[]; error: EngineError }[] = [];
    const { maxBatchItems, maxBatchChars, maxItemChars = maxBatchChars } = engine.capabilities;
    const pieces = new PieceAssembler([...leaders.values()], maxItemChars);
    const handle = (unitEvent: TranslateEvent) => {
      for (const ev of pieces.accept(unitEvent)) {
        const miss = misses.get(ev.id);
        if (!miss) continue;
        if (ev.type === 'error') {
          failed.push({ items: miss.items, error: ev.error });
          continue;
        }
        if (ev.type === 'done') cachePut(miss.key, ev.text);
        for (const item of miss.items) {
          if (ev.type === 'done') finish(item, ev.text);
          else post({ type: 'delta', batchId, id: item.id, text: ev.text });
        }
      }
    };
    await Promise.all(
      splitIntoBatches(pieces.units, { maxItems: maxBatchItems, maxChars: maxBatchChars }).map(
        async (batch) => {
          const settled = new Set<string>();
          try {
            await withSlot(engine, async () => {
              if (signal.aborted) throw new EngineError('aborted', 'Aborted');
              const events = engine.translate({
                items: batch,
                sourceLang,
                targetLang,
                pageContext: ai && msg.pageContext,
                terms: ai?.terms,
                customPrompt: ai?.customPrompt,
                signal,
              });
              for await (const ev of events) {
                if (ev.type !== 'delta') settled.add(ev.id);
                handle(ev);
              }
            });
          } catch (e) {
            const error = toEngineError(e);
            for (const { id } of batch) if (!settled.has(id)) handle({ type: 'error', id, error });
          }
        },
      ),
    );
    if (signal.aborted) return;

    const firstFailure = failed[0];
    if (!firstFailure) return;
    if (engine.kind === 'free-mt') await recordFreeFailure(engineId, firstFailure.error.message);
    const next = engine.kind === 'free-mt' ? chain[step + 1] : undefined;
    pending = [];
    for (const { items, error } of failed) {
      if (next && error.fallbackable) pending.push(...items);
      else postErrors(post, batchId, items, error);
    }
    if (next && pending.length) post({ type: 'fallback', batchId, from: engineId, to: next });
  }
}

function postErrors(
  post: Post,
  batchId: string,
  items: { id: string }[],
  { code, message }: { code: string; message: string },
) {
  for (const { id } of items) post({ type: 'error', batchId, id, code, message });
}

/** Answer a batch that failed validation, or its sender would wait for it forever. */
function rejectInvalid(raw: unknown, post: Post) {
  const envelope = v.safeParse(BatchEnvelopeSchema, raw);
  if (!envelope.success) return;
  const { batchId, items } = envelope.output;
  postErrors(post, batchId, items, { code: 'bad-request', message: 'Invalid or oversized text' });
  post({ type: 'batch-end', batchId });
}

export function listenForTranslatePorts() {
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== TRANSLATE_PORT) return;
    const controllers = new Map<string, AbortController>();
    let open = true;
    const post: Post = (m) => {
      if (!open) return;
      try {
        port.postMessage(m);
      } catch {
        open = false;
      }
    };
    port.onDisconnect.addListener(() => {
      open = false;
      for (const c of controllers.values()) c.abort();
    });
    port.onMessage.addListener((raw: unknown) => {
      const parsed = v.safeParse(ClientMessageSchema, raw);
      if (!parsed.success) return rejectInvalid(raw, post);
      const msg = parsed.output;
      if (msg.type === 'ping') return;
      if (msg.type === 'cancel') {
        controllers.get(msg.batchId)?.abort();
        return;
      }
      const ac = new AbortController();
      controllers.set(msg.batchId, ac);
      runBatch(msg, post, ac.signal)
        .catch((e: unknown) => postErrors(post, msg.batchId, msg.items, toEngineError(e)))
        .finally(() => {
          controllers.delete(msg.batchId);
          post({ type: 'batch-end', batchId: msg.batchId });
        });
    });
  });
}
