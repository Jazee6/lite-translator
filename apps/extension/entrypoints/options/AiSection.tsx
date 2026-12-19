import type { TermEntry } from '@lite/core';
import { Button } from '@lite/ui/components/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@lite/ui/components/card';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@lite/ui/components/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@lite/ui/components/field';
import { Input } from '@lite/ui/components/input';
import { Item, ItemActions, ItemContent, ItemTitle } from '@lite/ui/components/item';
import { Skeleton } from '@lite/ui/components/skeleton';
import { Spinner } from '@lite/ui/components/spinner';
import { Textarea } from '@lite/ui/components/textarea';
import { useForm } from '@tanstack/react-form';
import { BookOpenIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from '@lite/ui/components/toast';
import * as v from 'valibot';
import { t } from '@/src/i18n';
import { getCustomPrompt, getTerms, setCustomPrompt, setTerms } from '@/src/settings';
import { FieldErrors, isInvalid, saveWithToast } from '@/src/ui/form';
import { downloadJson, pickJson } from '@/src/ui/json-file';
import { FormDialog } from '@/src/ui/FormDialog';
import { IconButton } from '@/src/ui/IconButton';

const TermSchema = v.object({
  source: v.pipe(v.string(), v.trim(), v.minLength(1, t('errRequired'))),
  target: v.pipe(v.string(), v.trim(), v.minLength(1, t('errRequired'))),
});

const PromptSchema = v.object({
  prompt: v.pipe(v.string(), v.maxLength(2000, t('errPromptLength'))),
});

const ImportSchema = v.object({
  terms: v.optional(v.array(v.object({ source: v.string(), target: v.string() }))),
  customPrompt: v.optional(v.string()),
});

export function AiSection() {
  const [terms, setTermsState] = useState<TermEntry[]>();
  const [prompt, setPrompt] = useState<string>();
  useEffect(() => {
    void getTerms().then(setTermsState);
    void getCustomPrompt().then(setPrompt);
  }, []);
  if (!terms || prompt === undefined) return <Skeleton className="h-96" />;

  const saveTerms = (next: TermEntry[]) =>
    saveWithToast(async () => {
      await setTerms(next);
      setTermsState(next);
    });

  const importJson = async () => {
    try {
      const data = v.parse(ImportSchema, await pickJson());
      if (data.terms) await setTerms(data.terms);
      if (data.customPrompt !== undefined) await setCustomPrompt(data.customPrompt);
      setTermsState(await getTerms());
      setPrompt(await getCustomPrompt());
      toast.add({ title: t('imported'), type: 'success' });
    } catch (e) {
      toast.add({
        title: t('importFailed', e instanceof v.ValiError ? t('errFileFormat') : String(e)),
        type: 'error',
      });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('termList')}</CardTitle>
          <CardDescription>{t('termListHint')}</CardDescription>
          <CardAction className="flex gap-2">
            <AddTermDialog
              onAdd={(term) => saveTerms([...terms.filter((x) => x.source !== term.source), term])}
            />
            <Button size="sm" variant="outline" onClick={() => void importJson()}>
              {t('importJson')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadJson('lite-translator-ai.json', { terms, customPrompt: prompt })
              }
            >
              {t('exportJson')}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {terms.length ? (
            terms.map((term) => (
              <Item key={term.source} variant="outline" size="sm">
                <ItemContent>
                  <ItemTitle>
                    {term.source} → {term.target}
                  </ItemTitle>
                </ItemContent>
                <ItemActions>
                  <IconButton
                    size="icon-xs"
                    variant="ghost"
                    label={t('delete')}
                    onClick={() => void saveTerms(terms.filter((x) => x !== term))}
                  >
                    <Trash2Icon />
                  </IconButton>
                </ItemActions>
              </Item>
            ))
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BookOpenIcon />
                </EmptyMedia>
                <EmptyTitle>{t('listEmpty')}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
      <PromptForm key={prompt} initial={prompt} onSaved={setPrompt} />
    </div>
  );
}

function AddTermDialog({ onAdd }: { onAdd: (t: TermEntry) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const form = useForm({
    defaultValues: { source: '', target: '' },
    validators: { onSubmit: TermSchema },
    onSubmit: async ({ value }) => {
      await onAdd({ source: value.source.trim(), target: value.target.trim() });
      setOpen(false);
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          form.reset();
          setOpen(true);
        }}
      >
        <PlusIcon />
        {t('add')}
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('addTerm')}
        formId="term-form"
        submitLabel={t('add')}
        onSubmit={() => void form.handleSubmit()}
      >
        <form.Field name="source">
          {(field) => (
            <Field data-invalid={isInvalid(field)}>
              <FieldLabel htmlFor="term-source">{t('termSource')}</FieldLabel>
              <Input
                id="term-source"
                aria-invalid={isInvalid(field)}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              <FieldErrors field={field} />
            </Field>
          )}
        </form.Field>
        <form.Field name="target">
          {(field) => (
            <Field data-invalid={isInvalid(field)}>
              <FieldLabel htmlFor="term-target">{t('termTarget')}</FieldLabel>
              <Input
                id="term-target"
                aria-invalid={isInvalid(field)}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              <FieldErrors field={field} />
            </Field>
          )}
        </form.Field>
      </FormDialog>
    </>
  );
}

function PromptForm({ initial, onSaved }: { initial: string; onSaved: (s: string) => void }) {
  const form = useForm({
    defaultValues: { prompt: initial },
    validators: { onSubmit: PromptSchema },
    onSubmit: ({ value }) =>
      saveWithToast(async () => {
        await setCustomPrompt(value.prompt);
        onSaved(value.prompt);
      }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('customPrompt')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          id="prompt-form"
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
          <FieldGroup>
            <form.Field name="prompt">
              {(field) => (
                <Field data-invalid={isInvalid(field)}>
                  <FieldLabel htmlFor="prompt" className="sr-only">
                    {t('customPrompt')}
                  </FieldLabel>
                  <Textarea
                    id="prompt"
                    aria-invalid={isInvalid(field)}
                    className="min-h-32"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                  <FieldDescription>{t('customPromptHint')}</FieldDescription>
                  <FieldErrors field={field} />
                </Field>
              )}
            </form.Field>
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter align="end">
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(submitting) => (
            <Button type="submit" form="prompt-form" disabled={submitting}>
              {submitting ? <Spinner /> : null}
              {t('save')}
            </Button>
          )}
        </form.Subscribe>
      </CardFooter>
    </Card>
  );
}
