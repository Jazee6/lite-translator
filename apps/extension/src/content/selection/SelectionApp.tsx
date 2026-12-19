import { escapeText, stripPlaceholders } from '@lite/core';
import { Alert, AlertDescription } from '@lite/ui/components/alert';
import { Button } from '@lite/ui/components/button';
import { Card, CardContent, CardFooter } from '@lite/ui/components/card';
import { Spinner } from '@lite/ui/components/spinner';
import { CopyIcon, LanguagesIcon, PanelRightIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { sendMessage, type ContentConfig } from '../../messaging';
import { StreamClient } from '../../stream-client';
import { IconButton } from '../../ui/IconButton';
import { LanguageSelect } from '../../ui/LanguageSelect';

const MAX_SELECTION = 3000;
const TRANSLATION_TAG = 'lt-translation';
const PANEL_WIDTH = 360;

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
  const rect = range.getBoundingClientRect();
  if (!rect.width && !rect.height) return undefined;
  return { text, x: rect.right, top: rect.top, bottom: rect.bottom };
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** Selection Translation: floating button + result panel (architecture.md §7). */
export function SelectionApp({ host, getConfig }: Props) {
  const [anchor, setAnchor] = useState<Anchor>();
  const [open, setOpen] = useState(false);
  const [targetLang, setTargetLang] = useState<string>();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const client = useRef<StreamClient>(null);
  const batch = useRef<string>(undefined);

  const close = useCallback(() => {
    if (batch.current) client.current?.cancel(batch.current);
    setAnchor(undefined);
    setOpen(false);
    setStatus('idle');
  }, []);

  const translate = useCallback(
    (a: Anchor, target?: string) => {
      client.current ??= new StreamClient();
      if (batch.current) client.current.cancel(batch.current);
      setOpen(true);
      setStatus('loading');
      setText('');
      setError('');
      let acc = '';
      batch.current = client.current.send(
        {
          scene: 'selection',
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
            <AlertDescription>{error}</AlertDescription>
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
          className="mr-auto"
          aria-label={t('targetLanguage')}
          value={targetLang ?? getConfig().targetLang}
          onChange={(e) => {
            setTargetLang(e.target.value);
            translate(anchor, e.target.value);
          }}
        />
        {status === 'error' ? (
          <Button size="sm" variant="outline" onClick={() => translate(anchor, targetLang)}>
            {t('retry')}
          </Button>
        ) : null}
        <IconButton
          size="icon-sm"
          variant="ghost"
          label={t('copy')}
          disabled={status !== 'done'}
          // navigator.clipboard is missing on http pages.
          onClick={() => void navigator.clipboard?.writeText(text).catch(() => {})}
        >
          <CopyIcon />
        </IconButton>
        <IconButton
          size="icon-sm"
          variant="ghost"
          label={t('openSidePanel')}
          tooltip={t('openSidePanel')}
          onClick={() => void sendMessage('openSidePanel', undefined).catch(() => {})}
        >
          <PanelRightIcon />
        </IconButton>
        <IconButton size="icon-sm" variant="ghost" label={t('close')} onClick={close}>
          <XIcon />
        </IconButton>
      </CardFooter>
    </Card>
  );
}
