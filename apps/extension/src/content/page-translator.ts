import {
  decodeInline,
  stripPlaceholders,
  type EncodedParagraph,
  type PageContext,
} from '@lite/core';
import { t } from '../i18n';
import type { PageState, PageStatus } from '../messaging';
import { NEEDS_DOWNLOAD } from '../platform/builtin';
import type { DisplayMode, TranslationStyle } from '../settings';
import { StreamClient } from '../stream-client';
import type { ServerMessage } from '../stream-protocol';
import { isAlreadyTarget } from './lang-detect';
import { injectPageStyle, removePageStyle } from './page-style';
import {
  encodeParagraph,
  OWN_TAG,
  plainText,
  Scanner,
  type ParagraphCandidate,
} from './paragraphs';
import {
  applyMode,
  buildNodes,
  restore,
  setStyle,
  showError,
  showLoading,
  showStreaming,
  showTranslation,
  type RenderTarget,
} from './render';

type ParagraphState = 'observed' | 'queued' | 'translating' | 'done' | 'error' | 'skipped';

interface Paragraph extends RenderTarget {
  id: string;
  encoded: EncodedParagraph<Node>;
  state: ParagraphState;
  stream: string;
  distance: number;
}

const MAX_ITEMS_PER_MESSAGE = 40;

export interface PageOptions {
  sourceLang?: string;
  targetLang: string;
  engineId: string;
  displayMode: DisplayMode;
  style: TranslationStyle;
}

/** Page Translation of the current document (architecture.md §5). */
export class PageTranslator {
  status: PageStatus = 'idle';
  private opts!: PageOptions;
  private sourceLang?: string;
  private readonly client = new StreamClient();
  private scanner = new Scanner();
  private readonly paragraphs = new Map<string, Paragraph>();
  private byHost = new WeakMap<Element, Paragraph[]>();
  private readonly queue = new Set<Paragraph>();
  private readonly batches = new Map<string, Set<string>>();
  private io?: IntersectionObserver;
  private mo?: MutationObserver;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private mutationTimer?: ReturnType<typeof setTimeout>;
  private pendingRoots = new Set<Element>();
  private seq = 0;
  private fallback?: { from: string; to: string };
  private builtinNeedsDownload = false;
  /** Bumped by stop() so async work from an earlier session can tell it is stale. */
  private session = 0;

  state(): PageState {
    let done = 0;
    let failed = 0;
    let total = 0;
    for (const p of this.paragraphs.values()) {
      if (p.state === 'skipped') continue;
      total++;
      if (p.state === 'done') done++;
      if (p.state === 'error') failed++;
    }
    return {
      status: this.status,
      displayMode: this.opts?.displayMode ?? 'bilingual',
      sourceLang: this.sourceLang,
      engineId: this.opts?.engineId,
      done,
      failed,
      total,
      fallback: this.fallback,
      builtinNeedsDownload: this.builtinNeedsDownload,
    };
  }

  start(opts: PageOptions) {
    if (this.status !== 'idle') this.stop();
    this.opts = opts;
    this.sourceLang = opts.sourceLang;
    this.status = 'translating';
    this.fallback = undefined;
    this.builtinNeedsDownload = false;
    injectPageStyle();
    this.io = new IntersectionObserver((entries) => this.onIntersect(entries), {
      rootMargin: '100% 0px',
    });
    this.mo = new MutationObserver((records) => this.onMutations(records));
    this.mo.observe(document.body, { childList: true, subtree: true });
    this.addCandidates(this.scanner.scan(document.body));
    this.changed();
  }

  stop() {
    this.session++;
    this.client.cancelAll();
    this.io?.disconnect();
    this.mo?.disconnect();
    clearTimeout(this.flushTimer);
    clearTimeout(this.mutationTimer);
    for (const p of this.paragraphs.values()) {
      restore(p);
      if (!p.anonymous) p.host.removeAttribute('data-lt-p');
    }
    this.paragraphs.clear();
    this.byHost = new WeakMap();
    this.queue.clear();
    this.batches.clear();
    this.pendingRoots.clear();
    this.scanner = new Scanner();
    removePageStyle();
    this.status = 'idle';
    this.changed();
  }

  setDisplayMode(mode: DisplayMode) {
    if (!this.opts) return;
    this.opts.displayMode = mode;
    for (const p of this.paragraphs.values()) applyMode(p, mode);
    this.changed();
  }

  setStyle(style: TranslationStyle) {
    if (!this.opts) return;
    this.opts.style = style;
    for (const p of this.paragraphs.values()) setStyle(p, style);
  }

  private changed() {
    if (this.status !== 'idle') {
      const busy = [...this.paragraphs.values()].some(
        (p) => p.state === 'queued' || p.state === 'translating',
      );
      this.status = busy ? 'translating' : 'translated';
    }
  }

  private addCandidates(candidates: ParagraphCandidate[]) {
    for (const c of candidates) {
      const encoded = encodeParagraph(c.nodes);
      if (!encoded.text.trim()) continue;
      const p: Paragraph = {
        ...c,
        id: `p${++this.seq}`,
        encoded,
        state: 'observed',
        stream: '',
        distance: 0,
      };
      this.paragraphs.set(p.id, p);
      if (c.anonymous) for (const n of c.nodes) this.scanner.claimed.add(n);
      else c.host.setAttribute('data-lt-p', '');
      const list = this.byHost.get(c.host) ?? [];
      list.push(p);
      this.byHost.set(c.host, list);
      this.io?.observe(c.host);
    }
  }

  private onIntersect(entries: IntersectionObserverEntry[]) {
    const center = window.innerHeight / 2;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      this.io?.unobserve(e.target);
      for (const p of this.byHost.get(e.target) ?? []) {
        if (p.state !== 'observed') continue;
        p.state = 'queued';
        p.distance = Math.abs(e.boundingClientRect.top + e.boundingClientRect.height / 2 - center);
        this.queue.add(p);
      }
    }
    this.scheduleFlush();
  }

  private onMutations(records: MutationRecord[]) {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        const el = n as Element;
        if (
          el.tagName === OWN_TAG ||
          // Our own nodes moving back in (Bilingual after Translation Only).
          this.scanner.claimed.has(el) ||
          el.closest(OWN_TAG.toLowerCase()) ||
          el.closest('[data-lt-p]')
        )
          continue;
        this.pendingRoots.add(el);
      }
    }
    if (!this.pendingRoots.size) return;
    clearTimeout(this.mutationTimer);
    this.mutationTimer = setTimeout(() => {
      const roots = [...this.pendingRoots].filter((el) => el.isConnected);
      this.pendingRoots.clear();
      for (const root of roots) this.addCandidates(this.scanner.scan(root));
      this.changed();
    }, 300);
  }

  private scheduleFlush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), 80);
  }

  private async flush() {
    if (this.status === 'idle' || !this.queue.size) return;
    const session = this.session;
    const ordered = [...this.queue].toSorted((a, b) => a.distance - b.distance);
    this.queue.clear();
    const skip = await Promise.all(
      ordered.map((p) => isAlreadyTarget(plainText(p.nodes), this.opts.targetLang)),
    );
    if (session !== this.session) return;
    const send: Paragraph[] = [];
    for (const [i, p] of ordered.entries()) {
      if (skip[i]) p.state = 'skipped';
      else send.push(p);
    }
    for (let i = 0; i < send.length; i += MAX_ITEMS_PER_MESSAGE)
      this.sendBatch(send.slice(i, i + MAX_ITEMS_PER_MESSAGE));
    this.changed();
  }

  private sendBatch(list: Paragraph[]) {
    for (const p of list) {
      p.state = 'translating';
      p.stream = '';
      showLoading(p, this.opts.style);
    }
    const ids = new Set(list.map((p) => p.id));
    const batchId = this.client.send(
      {
        scene: 'page',
        engineId: this.opts.engineId,
        items: list.map((p) => ({ id: p.id, text: p.encoded.text })),
        sourceLang: this.sourceLang,
        targetLang: this.opts.targetLang,
        pageContext: pageContext(),
      },
      (m) => this.onServerMessage(m),
      () => this.requeue(ids),
    );
    this.batches.set(batchId, ids);
  }

  private requeue(ids: Set<string>) {
    for (const id of ids) {
      const p = this.paragraphs.get(id);
      if (p?.state === 'translating') {
        p.state = 'queued';
        this.queue.add(p);
      }
    }
    this.scheduleFlush();
  }

  private onServerMessage(m: ServerMessage) {
    if (m.type === 'fallback') {
      this.fallback = { from: m.from, to: m.to };
      this.changed();
      return;
    }
    if (m.type === 'batch-end') {
      for (const id of this.batches.get(m.batchId) ?? []) {
        const p = this.paragraphs.get(id);
        if (p?.state === 'translating') this.fail(p, 'unknown');
      }
      this.batches.delete(m.batchId);
      this.changed();
      return;
    }
    const p = this.paragraphs.get(m.id);
    if (!p || p.state !== 'translating') return;
    if (m.type === 'delta') {
      p.stream += m.text;
      showStreaming(p, this.opts.style, p.stream.replace(/<[^>]*>/g, ''));
    } else if (m.type === 'done') {
      if (sameText(m.text, p.encoded.text)) {
        // A name or code the Engine left as is ("API", "Trust Hub"): showing it again adds nothing.
        restore(p);
        p.state = 'skipped';
        this.changed();
        return;
      }
      const decoded = decodeInline(m.text, p.encoded.slots, 'xml');
      showTranslation(p, this.opts.style, this.opts.displayMode, buildNodes(decoded.nodes));
      p.state = 'done';
      this.changed();
    } else {
      if (m.message === NEEDS_DOWNLOAD) this.builtinNeedsDownload = true;
      this.fail(p, m.message);
      this.changed();
    }
  }

  private fail(p: Paragraph, message: string) {
    p.state = 'error';
    showError(p, this.opts.style, t('retry'), message, () => {
      p.state = 'queued';
      this.queue.add(p);
      this.scheduleFlush();
    });
  }
}

const normalize = (encoded: string) => stripPlaceholders(encoded).replace(/\s+/g, ' ').trim();
const sameText = (a: string, b: string) => normalize(a) === normalize(b);

function pageContext(): PageContext {
  const meta = (sel: string) =>
    document.querySelector<HTMLMetaElement>(sel)?.content?.trim() || undefined;
  return {
    title: document.title.slice(0, 200) || undefined,
    siteName: meta('meta[property="og:site_name"]') ?? location.hostname,
    summary: (meta('meta[name="description"]') ?? meta('meta[property="og:description"]'))?.slice(
      0,
      400,
    ),
  };
}
