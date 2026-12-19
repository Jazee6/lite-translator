import { emptyRules, type AutoTranslateRules } from '@lite/core';
import { Button } from '@lite/ui/components/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@lite/ui/components/card';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@lite/ui/components/empty';
import { Field } from '@lite/ui/components/field';
import { Input } from '@lite/ui/components/input';
import { Item, ItemActions, ItemContent, ItemTitle } from '@lite/ui/components/item';
import { Skeleton } from '@lite/ui/components/skeleton';
import { useForm } from '@tanstack/react-form';
import { GlobeIcon, LanguagesIcon, PlusIcon, Trash2Icon, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import * as v from 'valibot';
import { t } from '@/src/i18n';
import { LANGUAGE_CODES, languageLabel } from '@/src/languages';
import { getAutoRules, setAutoRules } from '@/src/settings';
import { FieldErrors, isInvalid, saveWithToast } from '@/src/ui/form';
import { FormDialog } from '@/src/ui/FormDialog';
import { IconButton } from '@/src/ui/IconButton';
import { LanguageSelect } from '@/src/ui/LanguageSelect';

const SiteSchema = v.object({
  value: v.pipe(
    v.string(),
    v.trim(),
    v.toLowerCase(),
    v.regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/, t('errSite')),
  ),
});

export function RulesSection() {
  const [rules, setRules] = useState<AutoTranslateRules>();
  useEffect(() => void getAutoRules().then((r) => setRules({ ...emptyRules(), ...r })), []);
  if (!rules) return <Skeleton className="h-96" />;

  // Apply each edit to the stored rules, not this page's copy, so popup changes are kept.
  const save = (key: keyof AutoTranslateRules, edit: (list: string[]) => string[]) =>
    saveWithToast(async () => {
      const current = { ...emptyRules(), ...(await getAutoRules()) };
      const next = { ...current, [key]: edit(current[key]) };
      await setAutoRules(next);
      setRules(next);
    });
  const add = (key: keyof AutoTranslateRules, value: string) =>
    rules[key].includes(value)
      ? Promise.resolve()
      : save(key, (list) => (list.includes(value) ? list : [...list, value]));
  const remove = (key: keyof AutoTranslateRules, value: string) =>
    void save(key, (list) => list.filter((x) => x !== value));

  return (
    <div className="flex flex-col gap-6">
      {(['alwaysSites', 'neverSites'] as const).map((key) => (
        <Card key={key}>
          <CardHeader>
            <CardTitle>{t(key)}</CardTitle>
            <CardAction>
              <SiteDialog onAdd={(site) => add(key, site)} />
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <RuleList
              icon={GlobeIcon}
              values={rules[key]}
              label={(x) => x}
              onRemove={(x) => remove(key, x)}
            />
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader>
          <CardTitle>{t('alwaysLanguages')}</CardTitle>
          <CardAction>
            <LanguageDialog onAdd={(lang) => add('alwaysLanguages', lang)} />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <RuleList
            icon={LanguagesIcon}
            values={rules.alwaysLanguages}
            label={languageLabel}
            onRemove={(x) => remove('alwaysLanguages', x)}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick}>
      <PlusIcon />
      {t('add')}
    </Button>
  );
}

function SiteDialog({ onAdd }: { onAdd: (site: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const form = useForm({
    defaultValues: { value: '' },
    validators: { onSubmit: SiteSchema },
    onSubmit: async ({ value }) => {
      await onAdd(value.value.trim().toLowerCase());
      setOpen(false);
    },
  });
  return (
    <>
      <AddButton
        onClick={() => {
          form.reset();
          setOpen(true);
        }}
      />
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('addSite')}
        formId="site-form"
        submitLabel={t('add')}
        onSubmit={() => void form.handleSubmit()}
      >
        <form.Field name="value">
          {(field) => (
            <Field data-invalid={isInvalid(field)}>
              <Input
                aria-label={t('addSite')}
                placeholder={t('sitePlaceholder')}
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

function LanguageDialog({ onAdd }: { onAdd: (lang: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState<string>(LANGUAGE_CODES[2]);
  return (
    <>
      <AddButton onClick={() => setOpen(true)} />
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t('addLanguage')}
        formId="language-form"
        submitLabel={t('add')}
        onSubmit={() => void onAdd(lang).then(() => setOpen(false))}
      >
        <Field>
          <LanguageSelect
            aria-label={t('addLanguage')}
            className="w-full"
            value={lang}
            onChange={(e) => setLang(e.target.value)}
          />
        </Field>
      </FormDialog>
    </>
  );
}

function RuleList({
  icon: Icon,
  values,
  label,
  onRemove,
}: {
  icon: LucideIcon;
  values: string[];
  label: (v: string) => string;
  onRemove: (v: string) => void;
}) {
  if (!values.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon />
          </EmptyMedia>
          <EmptyTitle>{t('listEmpty')}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  return values.map((x) => (
    <Item key={x} variant="outline" size="sm">
      <ItemContent>
        <ItemTitle>{label(x)}</ItemTitle>
      </ItemContent>
      <ItemActions>
        <IconButton size="icon-xs" variant="ghost" label={t('delete')} onClick={() => onRemove(x)}>
          <Trash2Icon />
        </IconButton>
      </ItemActions>
    </Item>
  ));
}
