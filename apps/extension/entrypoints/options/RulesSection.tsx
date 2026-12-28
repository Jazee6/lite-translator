import {
  emptyRules,
  listSiteRules,
  setSiteRule,
  type AutoTranslateRules,
  type SiteRule,
} from '@lite/core';
import { Button } from '@lite/ui/components/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@lite/ui/components/card';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@lite/ui/components/empty';
import { Field, FieldLabel } from '@lite/ui/components/field';
import { Input } from '@lite/ui/components/input';
import { Item, ItemActions, ItemContent, ItemTitle } from '@lite/ui/components/item';
import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import { Skeleton } from '@lite/ui/components/skeleton';
import { useForm } from '@tanstack/react-form';
import { GlobeIcon, LanguagesIcon, PlusIcon, Trash2Icon, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import * as v from 'valibot';
import { t } from '@/src/i18n';
import { LANGUAGE_CODES, languageLabel } from '@/src/languages';
import { getAutoRules, updateAutoRules, watchAutoRules } from '@/src/settings';
import { FieldErrors, isInvalid, toastSaveFailed } from '@/src/ui/form';
import { FormDialog } from '@/src/ui/FormDialog';
import { IconButton } from '@/src/ui/IconButton';
import { LanguageSelect } from '@/src/ui/LanguageSelect';

const SiteSchema = v.object({
  rule: v.picklist(['always', 'never']),
  value: v.pipe(
    v.string(),
    v.trim(),
    v.toLowerCase(),
    v.regex(/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/, t('errSite')),
  ),
});

export function RulesSection() {
  const [rules, setRules] = useState<AutoTranslateRules>();
  useEffect(() => {
    const load = () => void getAutoRules().then((r) => setRules({ ...emptyRules(), ...r }));
    load();
    return watchAutoRules(load);
  }, []);
  if (!rules) return <Skeleton className="h-96" />;

  const save = (change: (rules: AutoTranslateRules) => AutoTranslateRules) =>
    updateAutoRules(change).then(setRules, toastSaveFailed);
  const saveSite = (site: string, rule?: SiteRule) => save((r) => setSiteRule(r, site, rule));
  const saveLanguage = (lang: string, on: boolean) =>
    save((r) => ({
      ...r,
      alwaysLanguages: [...r.alwaysLanguages.filter((l) => l !== lang), ...(on ? [lang] : [])],
    }));
  const sites = listSiteRules(rules);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('siteRules')}</CardTitle>
          <CardAction>
            <SiteDialog onAdd={saveSite} />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {sites.map(({ site, rule }) => (
            <RuleItem key={site} label={site} onRemove={() => void saveSite(site)}>
              <SiteRuleSelect
                size="sm"
                aria-label={t('autoTranslateSite', site)}
                value={rule}
                onChange={(e) => void saveSite(site, e.target.value as SiteRule)}
              />
            </RuleItem>
          ))}
          {sites.length ? null : <RulesEmpty icon={GlobeIcon} />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('alwaysLanguages')}</CardTitle>
          <CardAction>
            <LanguageDialog onAdd={(lang) => saveLanguage(lang, true)} />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {rules.alwaysLanguages.map((lang) => (
            <RuleItem
              key={lang}
              label={languageLabel(lang)}
              onRemove={() => void saveLanguage(lang, false)}
            />
          ))}
          {rules.alwaysLanguages.length ? null : <RulesEmpty icon={LanguagesIcon} />}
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

function SiteRuleSelect(props: ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect {...props}>
      <NativeSelectOption value="always">{t('ruleAlways')}</NativeSelectOption>
      <NativeSelectOption value="never">{t('ruleNever')}</NativeSelectOption>
    </NativeSelect>
  );
}

function SiteDialog({ onAdd }: { onAdd: (site: string, rule: SiteRule) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const form = useForm({
    defaultValues: { value: '', rule: 'always' as SiteRule },
    validators: { onSubmit: SiteSchema },
    onSubmit: async ({ value }) => {
      await onAdd(value.value.trim().toLowerCase(), value.rule);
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
              <FieldLabel htmlFor="site">{t('site')}</FieldLabel>
              <Input
                id="site"
                placeholder={t('sitePlaceholder')}
                aria-invalid={isInvalid(field)}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
              />
              <FieldErrors field={field} />
            </Field>
          )}
        </form.Field>
        <form.Field name="rule">
          {(field) => (
            <Field>
              <FieldLabel htmlFor="site-rule">{t('navRules')}</FieldLabel>
              <SiteRuleSelect
                id="site-rule"
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value as SiteRule)}
              />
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

function RulesEmpty({ icon: Icon }: { icon: LucideIcon }) {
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
}

function RuleItem({
  label,
  onRemove,
  children,
}: {
  label: string;
  onRemove: () => void;
  children?: ReactNode;
}) {
  return (
    <Item variant="outline" size="sm">
      <ItemContent>
        <ItemTitle>{label}</ItemTitle>
      </ItemContent>
      <ItemActions>
        {children}
        <IconButton size="icon-xs" variant="ghost" label={t('delete')} onClick={onRemove}>
          <Trash2Icon />
        </IconButton>
      </ItemActions>
    </Item>
  );
}
