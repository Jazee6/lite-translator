import { escapeText, stripPlaceholders } from '@lite/core';
import { Alert, AlertDescription } from '@lite/ui/components/alert';
import { Button } from '@lite/ui/components/button';
import { Card, CardContent, CardFooter } from '@lite/ui/components/card';
import { Spinner } from '@lite/ui/components/spinner';
import { CheckIcon, CopyIcon, LanguagesIcon, PanelRightIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EngineInfo } from '../../engine-catalog';
import { t } from '../../i18n';
import { sendMessage, type ContentConfig } from '../../messaging';
import { StreamClient } from '../../stream-client';
import { EngineSelect } from '../../ui/EngineSelect';
import { IconButton } from '../../ui/IconButton';
import { LanguageSelect } from '../../ui/LanguageSelect';

const MAX_SELECTION = 3000;
const TRANSLATION_TAG = 'lt-translation';
const PANEL_WIDTH = 400;

interface Anchor {
  text: string;
  x: number;
  top: number;
  bottom: number;
}

interface Props {
  host: HTMLElement;
  getConfig: () => ContentConfig;
}

/**
 * Where the selected text starts and ends. The range's own box is no use here: once a block is
 * selected as a whole it counts in full, and its right edge can be far from the text.
 */
function selectedTextRects(range: Range): { first: DOMRect; last: DOMRect } | undefined {
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  walker.currentNode = range.startContainer;
  let first: DOMRect | undefined;
  let last: DOMRect | undefined;
  let entered = false;
  for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) {
    if (!(n instanceof Text)) continue;
    if (!range.intersectsNode(n)) {
      if (entered) break;
      continue;
    }
    entered = true;
    if (!n.data.trim()) continue;
    const part = document.createRange();
    part.selectNodeContents(n);
    if (n === range.startContainer) part.setStart(n, range.startOffset);
    if (n === range.endContainer) part.setEnd(n, range.endOffset);
    const rects = [...part.getClientRects()].filter((r) => r.width && r.height);
    first ??= rects[0];
    last = rects.at(-1) ?? last;
  }
  return first && last && { first, last };
}

function readSelection(): Anchor | undefined {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return undefined;
  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return undefined;
  if (active instanceof HTMLElement && active.isContentEditable) return undefined;
  const range = sel.getRangeAt(0);
  const start = range.startContainer;
  const startEl = start instanceof Element ? start : start.parentElement;
  // Selecting inside an inserted translation is not a new source text.
  if (startEl?.closest(TRANSLATION_TAG)) return undefined;
  let text = sel.toString();
  const fragment = range.cloneContents();
  if (fragment.querySelector(TRANSLATION_TAG)) {
    for (const el of fragment.querySelectorAll(TRANSLATION_TAG)) el.remove();
    text = fragment.textContent ?? '';
  }
  text = text.trim();
  if (!text || text.length > MAX_SELECTION) return undefined;
  const rects = selectedTextRects(range);
  if (!rects) return undefined;
  return { text, x: rects.last.right, top: rects.first.top, bottom: rects.last.bottom };
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** Selection Translation: floating button + result panel (architecture.md §7). */
export function SelectionApp({ host, getConfig }: Props) {
  const [anchor, setAnchor] = useState<Anchor>();
  const [open, setOpen] = useState(false);
  const [targetLang, setTargetLang] = useState<string>();
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  /** Picked in this panel; the Default Engine applies again to the next selection. */
  const [engineId, setEngineId] = useState<string>();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const client = useRef<StreamClient>(null);
  const batch = useRef<string>(undefined);

  const close = useCallback(() => {
    if (batch.current) client.current?.cancel(batch.current);
    setAnchor(undefined);
    setOpen(false);
    setStatus('idle');
    setEngineId(undefined);
  }, []);

  const translate = useCallback(
    (a: Anchor, target?: string, engine?: string) => {
      client.current ??= new StreamClient();
      if (batch.current) client.current.cancel(batch.current);
      setOpen(true);
      setStatus('loading');
      setText('');
      setError('');
      setCopied(false);
      // Providers may have changed since the last panel.
      void sendMessage('listEngines', undefined).then(setEngines, () => {});
      let acc = '';
      batch.current = client.current.send(
        {
          scene: 'selection',
          engineId: engine ?? getConfig().defaultEngineId,
          items: [{ id: 's', text: escapeText(a.text) }],
          targetLang: target ?? getConfig().targetLang,
        },
        (m) => {
          if (m.type === 'delta') {
            acc += m.text;
            setText(stripPlaceholders(acc));
          } else if (m.type === 'done') {
            setText(stripPlaceholders(m.text));
            setStatus('done');
            // A Free MT fallback answers with another engine than the one asked.
            setEngineId(m.engineId);
          } else if (m.type === 'error') {
            setError(m.message);
            setStatus('error');
          }
        },
        () => {
          setError(t('errorConnectionLost'));
          setStatus('error');
        },
      );
    },
    [getConfig],
  );

  useEffect(() => {
    const inside = (e: Event) => e.composedPath().includes(host);
    const onUp = (e: MouseEvent) => {
      if (inside(e) || getConfig().selectionTrigger === 'off') return;
      // Wait for the browser to finalise the selection.
      setTimeout(() => {
        const a = readSelection();
        if (!a) return;
        const trigger = getConfig().selectionTrigger;
        if (trigger === 'modifier' && !e.altKey) return;
        setAnchor(a);
        if (trigger === 'button') setOpen(false);
        else translate(a, targetLang);
      }, 0);
    };
    const onDown = (e: MouseEvent) => {
      if (!inside(e)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mouseup', onUp, true);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mouseup', onUp, true);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [host, getConfig, translate, close, targetLang]);

  useEffect(() => () => client.current?.dispose(), []);

  if (!anchor) return null;

  if (!open) {
    return (
      <IconButton
        size="icon-sm"
        variant="default"
        className="fixed shadow-md"
        style={{
          left: clamp(anchor.x + 4, 4, window.innerWidth - 36),
          top: clamp(anchor.bottom + 6, 4, window.innerHeight - 36),
        }}
        label={t('translateSelection')}
        onClick={() => translate(anchor, targetLang)}
      >
        <LanguagesIcon />
      </IconButton>
    );
  }

  const below = anchor.bottom + 8;
  const fitsBelow = below + 220 < window.innerHeight;
  const top = fitsBelow ? below : Math.max(8, anchor.top - 228);
  const left = clamp(anchor.x - PANEL_WIDTH / 2, 8, window.innerWidth - PANEL_WIDTH - 8);

  return (
    <Card size="sm" className="fixed shadow-lg" style={{ left, top, width: PANEL_WIDTH }}>
      <CardContent className="max-h-64 overflow-auto text-sm leading-relaxed whitespace-pre-wrap">
        {status === 'error' ? (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-col items-start gap-2">
              {error}
              <Button
                size="sm"
                variant="outline"
                onClick={() => translate(anchor, targetLang, engineId)}
              >
                {t('retry')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : text ? (
          text
        ) : (
          <Spinner />
        )}
      </CardContent>
      <CardFooter align="end">
        <LanguageSelect
          size="sm"
          className="w-28 shrink-0"
          aria-label={t('targetLanguage')}
          value={targetLang ?? getConfig().targetLang}
          onChange={(e) => {
            setTargetLang(e.target.value);
            translate(anchor, e.target.value, engineId);
          }}
        />
        <EngineSelect
          size="sm"
          className="min-w-0 flex-1"
          aria-label={t('engine')}
          engines={engines}
          value={engineId ?? getConfig().defaultEngineId}
          onChange={(e) => {
            setEngineId(e.target.value);
            translate(anchor, targetLang, e.target.value);
          }}
        />
        <div className="flex shrink-0">
          <IconButton
            label={t('copy')}
            tooltip={copied ? t('copied') : t('copy')}
            disabled={status !== 'done'}
            // navigator.clipboard is missing on http pages.
            onClick={() =>
              void navigator.clipboard?.writeText(text).then(
                () => setCopied(true),
                () => {},
              )
            }
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </IconButton>
          <IconButton
            label={t('openSidePanel')}
            tooltip={t('openSidePanel')}
            onClick={() => void sendMessage('openSidePanel', undefined).catch(() => {})}
          >
            <PanelRightIcon />
          </IconButton>
          <IconButton label={t('close')} onClick={close}>
            <XIcon />
          </IconButton>
        </div>
      </CardFooter>
    </Card>
  );
}
