import { Button } from '@lite/ui/components/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@lite/ui/components/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@lite/ui/components/field';
import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import { Skeleton } from '@lite/ui/components/skeleton';
import { Spinner } from '@lite/ui/components/spinner';
import { useForm } from '@tanstack/react-form';
import { useEffect, useRef, useState } from 'react';
import { t } from '@/src/i18n';
import { getGeneral, patchGeneral, type GeneralSettings } from '@/src/settings';
import { EngineSelect } from '@/src/ui/EngineSelect';
import { saveWithToast } from '@/src/ui/form';
import { LanguageSelect } from '@/src/ui/LanguageSelect';
import { useEngines } from '@/src/ui/use-engines';

export function GeneralSection() {
  const [initial, setInitial] = useState<GeneralSettings>();
  useEffect(() => void getGeneral().then(setInitial), []);
  if (!initial) return <Skeleton className="h-96" />;
  return <GeneralForm initial={initial} />;
}

function GeneralForm({ initial }: { initial: GeneralSettings }) {
  const engines = useEngines();
  const saved = useRef<Partial<GeneralSettings>>(initial);
  const form = useForm({
    defaultValues: {
      targetLang: initial.targetLang,
      defaultEngineId: initial.defaultEngineId,
      displayMode: initial.displayMode,
      translationStyle: initial.translationStyle,
      selectionTrigger: initial.selectionTrigger,
      theme: initial.theme,
    },
    // Patch only what changed here, so settings changed meanwhile in the popup are kept.
    onSubmit: ({ value }) =>
      saveWithToast(async () => {
        const patch = Object.fromEntries(
          Object.entries(value).filter(([k, x]) => saved.current[k as keyof typeof value] !== x),
        );
        await patchGeneral(patch);
        saved.current = value;
      }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('navGeneral')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          id="general-form"
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
          <FieldGroup>
            <form.Field name="targetLang">
              {(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>{t('targetLanguage')}</FieldLabel>
                  <LanguageSelect
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </Field>
              )}
            </form.Field>
            <form.Field name="defaultEngineId">
              {(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>{t('defaultEngine')}</FieldLabel>
                  <EngineSelect
                    id={field.name}
                    engines={engines}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </Field>
              )}
            </form.Field>
            <form.Field name="displayMode">
              {(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>{t('displayMode')}</FieldLabel>
                  <NativeSelect
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) =>
                      field.handleChange(e.target.value as GeneralSettings['displayMode'])
                    }
                  >
                    <NativeSelectOption value="bilingual">{t('bilingual')}</NativeSelectOption>
                    <NativeSelectOption value="translation-only">
                      {t('translationOnly')}
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
              )}
            </form.Field>
            <form.Field name="translationStyle">
              {(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>{t('translationStyle')}</FieldLabel>
                  <NativeSelect
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) =>
                      field.handleChange(e.target.value as GeneralSettings['translationStyle'])
                    }
                  >
                    <NativeSelectOption value="muted">{t('styleMuted')}</NativeSelectOption>
                    <NativeSelectOption value="underline">{t('styleUnderline')}</NativeSelectOption>
                    <NativeSelectOption value="highlight">{t('styleHighlight')}</NativeSelectOption>
                    <NativeSelectOption value="blur">{t('styleBlur')}</NativeSelectOption>
                    <NativeSelectOption value="plain">{t('stylePlain')}</NativeSelectOption>
                  </NativeSelect>
                </Field>
              )}
            </form.Field>
            <form.Field name="selectionTrigger">
              {(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>{t('selectionTrigger')}</FieldLabel>
                  <NativeSelect
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) =>
                      field.handleChange(e.target.value as GeneralSettings['selectionTrigger'])
                    }
                  >
                    <NativeSelectOption value="off">{t('triggerOff')}</NativeSelectOption>
                    <NativeSelectOption value="button">{t('triggerButton')}</NativeSelectOption>
                    <NativeSelectOption value="instant">{t('triggerInstant')}</NativeSelectOption>
                    <NativeSelectOption value="modifier">{t('triggerModifier')}</NativeSelectOption>
                  </NativeSelect>
                </Field>
              )}
            </form.Field>
            <form.Field name="theme">
              {(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>{t('theme')}</FieldLabel>
                  <NativeSelect
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value as GeneralSettings['theme'])}
                  >
                    <NativeSelectOption value="system">{t('themeSystem')}</NativeSelectOption>
                    <NativeSelectOption value="light">{t('themeLight')}</NativeSelectOption>
                    <NativeSelectOption value="dark">{t('themeDark')}</NativeSelectOption>
                  </NativeSelect>
                </Field>
              )}
            </form.Field>
            <Field>
              <FieldLabel>{t('shortcuts')}</FieldLabel>
              <FieldDescription>{t('shortcutsHint')}</FieldDescription>
            </Field>
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter align="end">
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(submitting) => (
            <Button type="submit" form="general-form" disabled={submitting}>
              {submitting ? <Spinner /> : null}
              {t('save')}
            </Button>
          )}
        </form.Subscribe>
      </CardFooter>
    </Card>
  );
}
