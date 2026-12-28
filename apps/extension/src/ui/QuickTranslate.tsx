import { escapeText, stripPlaceholders } from '@lite/core';
import { Alert, AlertDescription } from '@lite/ui/components/alert';
import { Button } from '@lite/ui/components/button';
import { Spinner } from '@lite/ui/components/spinner';
import { Textarea } from '@lite/ui/components/textarea';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@lite/ui/components/dropdown-menu';
import { Item, ItemContent, ItemHeader } from '@lite/ui/components/item';
import { ChevronDownIcon, CopyIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from '@/src/i18n';
import {
  DEFAULT_ENGINE_ID,
  getGeneral,
  getQuickDraft,
  patchGeneral,
  setQuickDraft,
} from '@/src/settings';
import { StreamClient } from '@/src/stream-client';
import { copyWithToast } from '@/src/ui/copy';
import { toastSaveFailed } from '@/src/ui/form';
import { LanguageSelect } from '@/src/ui/LanguageSelect';
import { useEngines } from '@/src/ui/use-engines';
import { IconButton } from '@/src/ui/IconButton';

interface Result {
  text: string;
  status: 'loading' | 'done' | 'error';
  error?: string;
}

/** Quick Translation with side-by-side engine comparison (architecture.md §7). */
export function QuickTranslate() {
  const engines = useEngines();
  const [input, setInput] = useState('');
  const [target, setTarget] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);
  const [defaultEngine, setDefaultEngine] = useState<string>();
  const [results, setResults] = useState<Record<string, Result>>({});
  const client = useRef(new StreamClient());
  const batches = useRef<string[]>([]);

  useEffect(() => {
    void getGeneral().then((g) => {
      setTarget(g.quickTargetLang ?? g.targetLang);
      setPicked(g.quickEngineIds ?? []);
      setDefaultEngine(g.defaultEngineId);
    });
    // Keep what was typed before the draft arrived.
    void getQuickDraft().then((draft) => setInput((typed) => typed || draft));
    const c = client.current;
    return () => c.dispose();
  }, []);

  // Remembered engines may have been deleted since; there is always at least one to use.
  const available = (ids: (string | undefined)[]) =>
    engines.map((e) => e.id).filter((id) => ids.includes(id));
  const selected =
    [picked, [defaultEngine], [DEFAULT_ENGINE_ID]].map(available).find((ids) => ids.length > 0) ??
    [];
  const label = (id: string) => engines.find((e) => e.id === id)?.label ?? id;
  const busy = selected.some((id) => results[id]?.status === 'loading');

  const pick = (id: string, on: boolean) => {
    const next = on ? [...selected, id] : selected.filter((x) => x !== id);
    if (!next.length) return;
    setPicked(next);
    void patchGeneral({ quickEngineIds: next }).catch(toastSaveFailed);
  };

  const run = () => {
    const text = input.trim();
    if (!text || !target || !selected.length) return;
    for (const b of batches.current) client.current.cancel(b);
    batches.current = [];
    setResults(
      Object.fromEntries(
        selected.map((id) => [id, { text: '', status: 'loading' } satisfies Result]),
      ),
    );
    for (const engineId of selected) {
      let acc = '';
      const set = (r: Partial<Result>) =>
        setResults((prev) => ({ ...prev, [engineId]: { ...prev[engineId]!, ...r } }));
      const id = client.current.send(
        {
          scene: 'quick',
          engineId,
          targetLang: target,
          items: [{ id: 'q', text: escapeText(text) }],
        },
        (m) => {
          if (m.type === 'delta') {
            acc += m.text;
            set({ text: stripPlaceholders(acc) });
          } else if (m.type === 'done') set({ text: stripPlaceholders(m.text), status: 'done' });
          else if (m.type === 'error') set({ status: 'error', error: m.message });
        },
        () => set({ status: 'error', error: t('errorConnectionLost') }),
      );
      batches.current.push(id);
    }
  };

  return (
    <div className="flex flex-col gap-3 pt-2">
      <Textarea
        autoFocus
        className="min-h-32"
        value={input}
        placeholder={t('inputPlaceholder')}
        onChange={(e) => {
          setInput(e.target.value);
          void setQuickDraft(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run();
        }}
      />
      <div className="flex items-center gap-2">
        <LanguageSelect
          id="qt-target"
          className="w-28 shrink-0"
          aria-label={t('targetLanguage')}
          value={target ?? ''}
          onChange={(e) => {
            setTarget(e.target.value);
            void patchGeneral({ quickTargetLang: e.target.value }).catch(toastSaveFailed);
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                className="min-w-0 flex-1 justify-between"
                aria-label={t('enginesToCompare')}
              />
            }
          >
            <span className="truncate">
              {selected.length > 1
                ? t('engineCount', String(selected.length))
                : selected.map(label)[0]}
            </span>
            <ChevronDownIcon className="text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto max-w-72">
            {engines.map((e) => (
              <DropdownMenuCheckboxItem
                key={e.id}
                checked={selected.includes(e.id)}
                onCheckedChange={(on: boolean) => pick(e.id, on)}
              >
                {e.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button onClick={run} disabled={!input.trim() || !selected.length}>
          {busy ? <Spinner /> : null}
          {t('translate')}
        </Button>
      </div>

      {selected
        .filter((id) => results[id])
        .map((id) => {
          const r = results[id]!;
          return (
            <Item key={id} variant="outline" size="sm">
              <ItemHeader className="text-xs text-muted-foreground">
                <span className="truncate">{label(id)}</span>
                <IconButton
                  size="icon-xs"
                  variant="ghost"
                  label={t('copy')}
                  disabled={r.status !== 'done'}
                  onClick={() => copyWithToast(r.text)}
                >
                  <CopyIcon />
                </IconButton>
              </ItemHeader>
              <ItemContent className="min-w-0 leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {r.status === 'error' ? (
                  <Alert variant="destructive">
                    <AlertDescription>{r.error}</AlertDescription>
                  </Alert>
                ) : r.text ? (
                  r.text
                ) : (
                  <Spinner />
                )}
              </ItemContent>
            </Item>
          );
        })}
    </div>
  );
}
