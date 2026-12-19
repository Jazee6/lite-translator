import { escapeText, stripPlaceholders } from '@lite/core';
import { Alert, AlertDescription } from '@lite/ui/components/alert';
import { Button } from '@lite/ui/components/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@lite/ui/components/card';
import { Field, FieldGroup, FieldLabel } from '@lite/ui/components/field';
import { Spinner } from '@lite/ui/components/spinner';
import { Textarea } from '@lite/ui/components/textarea';
import { ToggleGroup, ToggleGroupItem } from '@lite/ui/components/toggle-group';
import { CopyIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from '@lite/ui/components/toast';
import { t } from '@/src/i18n';
import { getGeneral, patchGeneral } from '@/src/settings';
import { StreamClient } from '@/src/stream-client';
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
  const [selected, setSelected] = useState<string[]>([]);
  const [results, setResults] = useState<Record<string, Result>>({});
  const client = useRef(new StreamClient());
  const batches = useRef<string[]>([]);

  useEffect(() => {
    void getGeneral().then((g) => {
      setTarget(g.quickTargetLang ?? g.targetLang);
      setSelected([g.defaultEngineId]);
    });
    const c = client.current;
    return () => c.dispose();
  }, []);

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
    <div className="flex flex-col gap-4 pt-2">
      <FieldGroup className="gap-3">
        <Textarea
          className="min-h-32"
          value={input}
          placeholder={t('inputPlaceholder')}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run();
          }}
        />
        <Field>
          <FieldLabel htmlFor="qt-target">{t('targetLanguage')}</FieldLabel>
          <LanguageSelect
            id="qt-target"
            className="w-full"
            value={target ?? ''}
            onChange={(e) => {
              setTarget(e.target.value);
              void patchGeneral({ quickTargetLang: e.target.value });
            }}
          />
        </Field>
        <Field>
          <FieldLabel>{t('enginesToCompare')}</FieldLabel>
          <ToggleGroup
            multiple
            variant="outline"
            size="sm"
            className="flex-wrap"
            value={selected}
            onValueChange={(v: string[]) => setSelected(v)}
          >
            {engines.map((e) => (
              <ToggleGroupItem key={e.id} value={e.id}>
                {e.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        <div className="flex justify-end">
          <Button onClick={run} disabled={!input.trim() || !selected.length}>
            {t('translate')}
          </Button>
        </div>
      </FieldGroup>

      {selected
        .filter((id) => results[id])
        .map((id) => {
          const r = results[id]!;
          return (
            <Card key={id} size="sm">
              <CardHeader>
                <CardTitle className="text-xs leading-6 text-muted-foreground">
                  {engines.find((e) => e.id === id)?.label ?? id}
                </CardTitle>
                <CardAction>
                  <IconButton
                    size="icon-xs"
                    variant="ghost"
                    label={t('copy')}
                    disabled={r.status !== 'done'}
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(r.text)
                        .then(() => toast.add({ title: t('copied'), type: 'success' }))
                    }
                  >
                    <CopyIcon />
                  </IconButton>
                </CardAction>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed whitespace-pre-wrap">
                {r.status === 'error' ? (
                  <Alert variant="destructive">
                    <AlertDescription>{r.error}</AlertDescription>
                  </Alert>
                ) : r.text ? (
                  r.text
                ) : (
                  <Spinner />
                )}
              </CardContent>
            </Card>
          );
        })}
    </div>
  );
}
