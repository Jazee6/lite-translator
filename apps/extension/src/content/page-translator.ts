import {
  decodeInline,
  isSameLanguage,
  normalizeLang,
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
import { fitLabels } from './fit';
import { detectParagraphLanguage, guessParagraphLanguage } from './lang-detect';
import { injectPageStyle, removePageStyle } from './page-style';
import {
  encodeParagraph,
  isExcluded,
  LETTER,
  OWN_TAG,
  plainText,
  Scanner,
  scanRoot,
  stylePass,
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
  sourceText,
  type RenderTarget,
} from './render';

type ParagraphState = 'observed' | 'queued' | 'translating' | 'done' | 'error' | 'skipped';

interface Paragraph extends RenderTarget {
  id: string;
  encoded: EncodedParagraph<Node>;
  /** Plain original text the encoding was made from. */
  text: string;
  state: ParagraphState;
  stream: string;
  distance: number;
  /** Times the service worker went away while translating this. */
  losses: number;
  /** Changed too often: the original stays, untranslated. */
  frozen: boolean;
}

const MAX_ITEMS_PER_MESSAGE = 40;
/** Added nodes are gathered for this long before they are scanned. */
const SCAN_DELAY_MS = 300;
/** A changed Paragraph is translated again once it has been left alone for this long. */
const SETTLE_MS = 1000;
/** Re-translations of one Paragraph; a ticking clock must not run up an endless bill. */
const MAX_CHANGES = 5;
const MAX_LOSSES = 3;

export interface PageOptions {
  sourceLang?: string;
  targetLang: string;
  engineId: string;
  displayMode: DisplayMode;
  style: TranslationStyle;
}

/** Page Translation of the current document (architecture.md §5). */
export class PageTranslator {
  private active = false;
  private opts!: PageOptions;
  private readonly client = new StreamClient();
  private readonly paragraphs = new Map<string, Paragraph>();
  /** Host element, or each node of an anonymous run → its Paragraph. */
  private owners = new WeakMap<Node, Paragraph>();
  private readonly scanner = new Scanner((n) => this.owners.has(n));
  private byHost = new WeakMap<Element, Paragraph[]>();
  /** Unrendered elements observed until they are shown. */
  private hidden = new WeakSet<Element>();
  private readonly queue = new Set<Paragraph>();
  private readonly batches = new Map<string, Set<string>>();
  private io?: IntersectionObserver;
  private mo?: MutationObserver;
  private flushTimer?: ReturnType<typeof setTimeout>;
  private scanTimer?: ReturnType<typeof setTimeout>;
  private settleTimer?: ReturnType<typeof setTimeout>;
  private readonly pendingRoots = new Set<Element>();
  /** Paragraphs the page has changed → time of the last change. */
  private readonly dirty = new Map<Paragraph, number>();
  private changes = new WeakMap<Node, { seen: Set<string>; count: number }>();
  /** Translations just shown, to be fitted into the page before the next paint. */
  private readonly unfitted = new Set<Paragraph>();
  private seq = 0;
  private fallback?: { from: string; to: string };
  private builtinNeedsDownload = false;
  private builtinSourceLang?: string;
  /** Bumped by stop() so async work from an earlier session can tell it is stale. */
  private session = 0;

  get status(): PageStatus {
    if (!this.active) return 'idle';
    for (const p of this.paragraphs.values())
      if (p.state === 'queued' || p.state === 'translating') return 'translating';
    return 'translated';
  }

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
      sourceLang: this.opts?.sourceLang,
      engineId: this.opts?.engineId,
      done,
      failed,
      total,
      fallback: this.fallback,
      builtinNeedsDownload: this.builtinNeedsDownload,
      builtinSourceLang: this.builtinSourceLang,
    };
  }

  start(opts: PageOptions) {
    if (this.active) this.stop();
    this.opts = opts;
    this.active = true;
    this.fallback = undefined;
    this.builtinNeedsDownload = false;
    this.builtinSourceLang = undefined;
    injectPageStyle();
    this.io = new IntersectionObserver((entries) => this.onIntersect(entries), {
      rootMargin: '100% 0px',
    });
    this.mo = new MutationObserver((records) => this.onMutations(records));
    this.mo.observe(document.body, { childList: true, characterData: true, subtree: true });
    this.scan(document.body);
  }

  stop() {
    this.session++;
    this.active = false;
    this.client.cancelAll();
    this.io?.disconnect();
    this.mo?.disconnect();
    clearTimeout(this.flushTimer);
    clearTimeout(this.scanTimer);
    clearTimeout(this.settleTimer);
    this.scanTimer = this.settleTimer = undefined;
    for (const p of this.paragraphs.values()) restore(p);
    this.paragraphs.clear();
    this.owners = new WeakMap();
    this.byHost = new WeakMap();
    this.hidden = new WeakSet();
    this.changes = new WeakMap();
    this.queue.clear();
    this.batches.clear();
    this.pendingRoots.clear();
    this.dirty.clear();
    this.unfitted.clear();
    removePageStyle();
  }

  setDisplayMode(mode: DisplayMode) {
    if (!this.opts) return;
    this.opts.displayMode = mode;
    this.write(() => {
      for (const p of this.paragraphs.values()) applyMode(p, mode);
    });
    if (mode === 'bilingual') for (const p of this.paragraphs.values()) this.fitSoon(p);
  }

  setStyle(style: TranslationStyle) {
    if (!this.opts) return;
    this.opts.style = style;
    for (const p of this.paragraphs.values()) setStyle(p, style);
  }

  private fitSoon(p: Paragraph) {
    if (!this.unfitted.size)
      requestAnimationFrame(() => {
        this.write(() => fitLabels(this.unfitted));
        this.unfitted.clear();
      });
    this.unfitted.add(p);
  }

  /** Change the page without mistaking that for a change made by the page itself. */
  private write(fn: () => void) {
    const theirs = this.mo?.takeRecords() ?? [];
    fn();
    this.mo?.takeRecords();
    if (theirs.length) this.onMutations(theirs);
  }

  private scan(root: Element) {
    stylePass(() => {
      if (isExcluded(root) || this.ownerOf(root)) return;
      const { paragraphs, hidden } = this.scanner.scan(root);
      for (const c of paragraphs) this.add(c);
      for (const el of hidden) {
        this.hidden.add(el);
        this.io?.observe(el);
      }
    });
  }

  private add(c: ParagraphCandidate) {
    const encoded = encodeParagraph(c.nodes);
    if (!encoded.text.trim()) return;
    const p: Paragraph = {
      ...c,
      id: `p${++this.seq}`,
      encoded,
      text: plainText(c.nodes),
      state: 'observed',
      stream: '',
      distance: 0,
      losses: 0,
      frozen: false,
    };
    this.paragraphs.set(p.id, p);
    for (const n of c.anonymous ? c.nodes : [c.host]) this.owners.set(n, p);
    const list = this.byHost.get(c.host);
    if (list) list.push(p);
    else this.byHost.set(c.host, [p]);
    this.io?.observe(c.host);
  }

  /** Forget a Paragraph and give the page its original back. */
  private drop(p: Paragraph) {
    restore(p);
    this.paragraphs.delete(p.id);
    this.queue.delete(p);
    this.dirty.delete(p);
    for (const n of p.anonymous ? p.nodes : [p.host]) this.owners.delete(n);
    const rest = (this.byHost.get(p.host) ?? []).filter((x) => x !== p);
    this.byHost.set(p.host, rest);
    if (!rest.length) this.io?.unobserve(p.host);
  }

  private ownerOf(node: Node): Paragraph | undefined {
    for (let n: Node | null = node; n; n = n.parentNode) {
      const p = this.owners.get(n);
      if (p) return p;
    }
    return undefined;
  }

  private onIntersect(entries: IntersectionObserverEntry[]) {
    const center = window.innerHeight / 2;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      this.io?.unobserve(e.target);
      if (this.hidden.delete(e.target)) this.addRoot(e.target);
      for (const p of this.byHost.get(e.target) ?? []) {
        if (p.state !== 'observed') continue;
        p.distance = Math.abs(e.boundingClientRect.top + e.boundingClientRect.height / 2 - center);
        this.enqueue(p);
      }
    }
  }

  private onMutations(records: MutationRecord[]) {
    for (const r of records) {
      const owner = this.ownerOf(r.target);
      if (owner) {
        this.touch(owner);
        continue;
      }
      if (r.type === 'characterData') {
        if (r.target.parentElement && LETTER.test(r.target.nodeValue ?? ''))
          this.addRoot(r.target.parentElement);
        continue;
      }
      for (const n of r.removedNodes) {
        const p = this.owners.get(n);
        if (p?.anonymous) this.touch(p);
      }
      // Removed Paragraphs are cleaned up along with the next scan.
      if (r.removedNodes.length) this.scheduleScan();
      for (const n of r.addedNodes) {
        if (this.owners.has(n)) continue;
        if (n instanceof Element) this.addRoot(n);
        else if (n instanceof Text && LETTER.test(n.data)) this.addRoot(r.target as Element);
      }
    }
  }

  private addRoot(el: Element) {
    this.pendingRoots.add(el);
    this.scheduleScan();
  }

  /** Not restarted by later changes, so a page that never rests still gets translated. */
  private scheduleScan() {
    this.scanTimer ??= setTimeout(() => {
      this.scanTimer = undefined;
      this.write(() => this.scanPending());
    }, SCAN_DELAY_MS);
  }

  private scanPending() {
    for (const p of this.paragraphs.values()) if (!isAttached(p)) this.drop(p);
    const roots = new Set([...this.pendingRoots].filter((el) => el.isConnected).map(scanRoot));
    this.pendingRoots.clear();
    for (const root of roots) {
      // Scanning the outer element covers it.
      let outer = root.parentElement;
      while (outer && !roots.has(outer)) outer = outer.parentElement;
      if (outer) continue;
      this.removeForeignWrappers(root);
      this.scan(root);
    }
  }

  /** The page may clone content we have already translated, our nodes included. */
  private removeForeignWrappers(root: Element) {
    for (const w of root.querySelectorAll(OWN_TAG.toLowerCase())) {
      const parent = w.parentElement;
      const known = parent && this.byHost.get(parent)?.some((p) => p.wrapper === w);
      if (!known && !this.ownerOf(w)) w.remove();
    }
  }

  /** The page changed a Paragraph: wait until it settles, then see what is different. */
  private touch(p: Paragraph) {
    if (p.frozen) return;
    this.dirty.set(p, Date.now());
    this.settleTimer ??= setTimeout(() => this.settle(), SETTLE_MS);
  }

  private settle() {
    this.settleTimer = undefined;
    const now = Date.now();
    let wait = SETTLE_MS;
    this.write(() => {
      for (const [p, at] of this.dirty) {
        const left = at + SETTLE_MS - now;
        if (left > 0) {
          wait = Math.min(wait, left);
          continue;
        }
        this.dirty.delete(p);
        this.refresh(p);
      }
    });
    if (this.dirty.size) this.settleTimer ??= setTimeout(() => this.settle(), wait);
  }

  private refresh(p: Paragraph) {
    if (this.paragraphs.get(p.id) !== p) return;
    if (!isAttached(p)) return this.drop(p);
    const text = sourceText(p);
    const intact = !p.wrapper || p.wrapper.isConnected;
    if (text === p.text && intact) {
      // Held back by flush() while it was changing.
      if (p.state === 'queued') this.enqueue(p);
      return;
    }
    const key = p.anonymous ? p.nodes[0]! : p.host;
    const change = this.changes.get(key) ?? { seen: new Set([p.text]), count: 0 };
    // Text seen before (a tooltip closing again) costs nothing: its translation is cached.
    if (!intact || !change.seen.has(text)) change.count++;
    change.seen.add(text);
    this.changes.set(key, change);
    if (change.count > MAX_CHANGES) {
      restore(p);
      p.state = 'skipped';
      p.frozen = true;
      return;
    }
    this.drop(p);
    this.scan(p.host);
  }

  private enqueue(p: Paragraph) {
    p.state = 'queued';
    this.queue.add(p);
    this.scheduleFlush();
  }

  private scheduleFlush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), 80);
  }

  private async flush() {
    if (!this.active || !this.queue.size) return;
    const session = this.session;
    // Text that is still changing waits for settle(), which queues it again.
    const ordered = [...this.queue]
      .filter((p) => !this.dirty.has(p))
      .toSorted((a, b) => a.distance - b.distance);
    this.queue.clear();
    const { targetLang } = this.opts;
    const inTarget = isSameLanguage(this.opts.sourceLang, targetLang);
    const langs = await Promise.all(
      ordered.map(async ({ text }) => {
        const lang = await detectParagraphLanguage(text);
        if (lang || !inTarget) return lang;
        // Unsure, on a page in the Target Language: a guess that agrees with the page settles it.
        const guess = await guessParagraphLanguage(text);
        return isSameLanguage(guess, targetLang) ? guess : undefined;
      }),
    );
    if (session !== this.session) return;
    // One Source Language per batch. The page's own only fills in for text too short to tell, and
    // not when it equals the Target Language: "from Chinese to Chinese" returns text untouched.
    const pageLang = inTarget ? undefined : normalizeLang(this.opts.sourceLang);
    const byLang = new Map<string | undefined, Paragraph[]>();
    for (const [i, p] of ordered.entries()) {
      if (this.paragraphs.get(p.id) !== p || p.state !== 'queued') continue;
      if (isSameLanguage(langs[i], targetLang)) {
        p.state = 'skipped';
        continue;
      }
      const lang = langs[i] ?? pageLang;
      const list = byLang.get(lang);
      if (list) list.push(p);
      else byLang.set(lang, [p]);
    }
    for (const [lang, list] of byLang)
      for (let i = 0; i < list.length; i += MAX_ITEMS_PER_MESSAGE)
        this.sendBatch(list.slice(i, i + MAX_ITEMS_PER_MESSAGE), lang);
  }

  private sendBatch(list: Paragraph[], sourceLang: string | undefined) {
    this.write(() => {
      for (const p of list) {
        p.state = 'translating';
        p.stream = '';
        showLoading(p, this.opts.style);
      }
    });
    const ids = new Set(list.map((p) => p.id));
    const batchId = this.client.send(
      {
        scene: 'page',
        engineId: this.opts.engineId,
        items: list.map((p) => ({ id: p.id, text: p.encoded.text })),
        sourceLang,
        targetLang: this.opts.targetLang,
        pageContext: pageContext(),
      },
      (m) => {
        if (m.type === 'error' && m.message === NEEDS_DOWNLOAD) {
          this.builtinNeedsDownload = true;
          this.builtinSourceLang = sourceLang ?? this.opts.sourceLang;
        }
        this.write(() => this.onServerMessage(m));
      },
      () => this.write(() => this.requeue(ids)),
    );
    this.batches.set(batchId, ids);
  }

  private requeue(ids: Set<string>) {
    for (const id of ids) {
      const p = this.paragraphs.get(id);
      if (p?.state !== 'translating') continue;
      // Something in this text may be what brings the worker down: do not try forever.
      if (++p.losses >= MAX_LOSSES) this.fail(p, t('errorConnectionLost'));
      else this.enqueue(p);
    }
  }

  private onServerMessage(m: ServerMessage) {
    if (m.type === 'fallback') {
      this.fallback = { from: m.from, to: m.to };
      return;
    }
    if (m.type === 'batch-end') {
      for (const id of this.batches.get(m.batchId) ?? []) {
        const p = this.paragraphs.get(id);
        if (p?.state === 'translating') this.fail(p, 'unknown');
      }
      this.batches.delete(m.batchId);
      return;
    }
    const p = this.paragraphs.get(m.id);
    if (!p || p.state !== 'translating') return;
    if (m.type === 'delta') {
      p.stream += m.text;
      // A tag or entity may have arrived only in part.
      const shown = p.stream.replace(/(?:<[^<>]*|&[#\w]{0,6})$/, '');
      showStreaming(p, this.opts.style, stripPlaceholders(shown));
    } else if (m.type === 'done') {
      if (sameText(m.text, p.encoded.text)) {
        // A name or code the Engine left as is ("API", "Trust Hub"): showing it again adds nothing.
        restore(p);
        p.state = 'skipped';
        return;
      }
      const decoded = decodeInline(m.text, p.encoded.slots);
      showTranslation(p, this.opts.style, this.opts.displayMode, buildNodes(decoded.nodes));
      p.state = 'done';
      this.fitSoon(p);
    } else {
      this.fail(p, m.message);
    }
  }

  private fail(p: Paragraph, message: string) {
    p.state = 'error';
    showError(p, this.opts.style, t('retry'), message, () => {
      p.losses = 0;
      this.enqueue(p);
    });
  }
}

const isAttached = (p: Paragraph) =>
  p.host.isConnected && (!p.anonymous || p.nodes.some((n) => n.parentNode === p.host));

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
