import { browser } from '#imports';
import {
  EngineError,
  splitIntoBatches,
  stripPlaceholders,
  type Engine,
  type TranslateItem,
} from '@lite/core';
import { toEngineError } from '@lite/engines';
import * as v from 'valibot';
import { engineChain, loadEngineConfig, resolveEngineId } from '../engine-catalog';
import { createEngine } from './engine-factory';
import { serviceWorkerBuiltinFactory } from '../platform/builtin';
import { getCustomPrompt, getTerms } from '../settings';
import {
  ClientMessageSchema,
  TRANSLATE_PORT,
  type BatchMessage,
  type ServerMessage,
} from '../stream-protocol';
import { addHistory, cacheGet, cacheKey, cachePut } from './cache';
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
  const byId = new Map(msg.items.map((i) => [i.id, i]));

  let pending: TranslateItem[] = msg.items;
  for (const [step, engineId] of chain.entries()) {
    if (!pending.length || signal.aborted) return;
    const engine = createEngine(engineId, cfg, serviceWorkerBuiltinFactory);
    const canFallback = engine?.kind === 'free-mt' && step < chain.length - 1;
    if (!engine) {
      for (const item of pending)
        post({
          type: 'error',
          batchId: msg.batchId,
          id: item.id,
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
    const aiContext = ai ? JSON.stringify([ai.terms, ai.customPrompt]) : undefined;
    const keys = new Map<string, string>();
    const misses: TranslateItem[] = [];
    for (const item of pending) {
      const key = await cacheKey({
        engineId,
        sourceLang,
        targetLang,
        aiContext,
        text: item.text,
      });
      keys.set(item.id, key);
      const hit = await cacheGet(key);
      if (hit === undefined) misses.push(item);
      else post({ type: 'done', batchId: msg.batchId, id: item.id, text: hit, engineId });
    }

    const failed: { item: TranslateItem; error: EngineError }[] = [];
    const batches = splitIntoBatches(misses, {
      maxItems: engine.capabilities.maxBatchItems,
      maxChars: engine.capabilities.maxBatchChars,
    });
    await Promise.all(
      batches.map(async (batch) => {
        const settled = new Set<string>();
        try {
          await withSlot(engine, async () => {
            if (signal.aborted) throw new EngineError('aborted', 'Aborted');
            const events = engine.translate({
              items: batch,
              sourceLang,
              targetLang,
              pageContext: engine.kind === 'ai' ? msg.pageContext : undefined,
              terms: ai?.terms,
              customPrompt: ai?.customPrompt,
              signal,
            });
            for await (const ev of events) {
              if (ev.type === 'delta') {
                post({ type: 'delta', batchId: msg.batchId, id: ev.id, text: ev.text });
                continue;
              }
              settled.add(ev.id);
              const item = byId.get(ev.id);
              if (!item) continue;
              if (ev.type === 'error') {
                failed.push({ item, error: ev.error });
                continue;
              }
              post({ type: 'done', batchId: msg.batchId, id: ev.id, text: ev.text, engineId });
              const key = keys.get(ev.id);
              if (key) void cachePut(key, ev.text).catch(() => {});
              if (msg.scene !== 'page') {
                void addHistory({
                  original: stripPlaceholders(item.text),
                  translation: stripPlaceholders(ev.text),
                  engineId,
                  scene: msg.scene,
                  targetLang,
                }).catch(() => {});
              }
            }
          });
        } catch (e) {
          const error = toEngineError(e);
          for (const item of batch) if (!settled.has(item.id)) failed.push({ item, error });
        }
      }),
    );
    if (signal.aborted) return;

    const retry = canFallback ? failed.filter((f) => f.error.fallbackable) : [];
    for (const f of failed) {
      if (!retry.includes(f))
        post({
          type: 'error',
          batchId: msg.batchId,
          id: f.item.id,
          code: f.error.code,
          message: f.error.message,
        });
    }
    const firstFailure = failed[0];
    if (engine.kind === 'free-mt' && firstFailure)
      await recordFreeFailure(engineId, firstFailure.error.message);
    const next = chain[step + 1];
    if (!retry.length || !next) return;
    post({ type: 'fallback', batchId: msg.batchId, from: engineId, to: next });
    pending = retry.map((r) => r.item);
  }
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
      if (!parsed.success) return;
      const msg = parsed.output;
      if (msg.type === 'ping') return;
      if (msg.type === 'cancel') {
        controllers.get(msg.batchId)?.abort();
        return;
      }
      const ac = new AbortController();
      controllers.set(msg.batchId, ac);
      runBatch(msg, post, ac.signal)
        .catch((e: unknown) => {
          const error = toEngineError(e);
          for (const item of msg.items)
            post({
              type: 'error',
              batchId: msg.batchId,
              id: item.id,
              code: error.code,
              message: error.message,
            });
        })
        .finally(() => {
          controllers.delete(msg.batchId);
          post({ type: 'batch-end', batchId: msg.batchId });
        });
    });
  });
}
