import { browser } from '#imports';
import { Button } from '@lite/ui/components/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@lite/ui/components/card';
import { FieldGroup } from '@lite/ui/components/field';
import { NativeSelect, NativeSelectOption } from '@lite/ui/components/native-select';
import { Skeleton } from '@lite/ui/components/skeleton';
import { createElement, useEffect, useState } from 'react';
import { injectPageStyle } from '@/src/content/page-style';
import { t } from '@/src/i18n';
import type { DisplayMode, GeneralSettings, TranslationStyle } from '@/src/settings';
import { EngineSelect } from '@/src/ui/EngineSelect';
import { toastSaveFailed } from '@/src/ui/form';
import { LanguageSelect } from '@/src/ui/LanguageSelect';
import { SettingRow } from '@/src/ui/SettingRow';
import { useEngines } from '@/src/ui/use-engines';
import { useGeneral } from '@/src/ui/use-general';

export function GeneralSection() {
  const { general, update } = useGeneral();
  const engines = useEngines();
  if (!general) return <Skeleton className="h-96" />;
  const save = (patch: Partial<GeneralSettings>) => void update(patch).catch(toastSaveFailed);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('tabTranslate')}</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup className="gap-4">
            <SettingRow label={t('targetLanguage')} htmlFor="targetLang">
              <LanguageSelect
                id="targetLang"
                className="w-56"
                value={general.targetLang}
                onChange={(e) => save({ targetLang: e.target.value })}
              />
            </SettingRow>
            <SettingRow label={t('defaultEngine')} htmlFor="defaultEngineId">
              <EngineSelect
                id="defaultEngineId"
                className="w-56"
                engines={engines}
                value={general.defaultEngineId}
                onChange={(e) => save({ defaultEngineId: e.target.value })}
              />
            </SettingRow>
            <SettingRow label={t('displayMode')} htmlFor="displayMode">
              <NativeSelect
                id="displayMode"
                className="w-56"
                value={general.displayMode}
                onChange={(e) => save({ displayMode: e.target.value as DisplayMode })}
              >
                <NativeSelectOption value="bilingual">{t('bilingual')}</NativeSelectOption>
                <NativeSelectOption value="translation-only">
                  {t('translationOnly')}
                </NativeSelectOption>
              </NativeSelect>
            </SettingRow>
            <SettingRow label={t('translationStyle')} htmlFor="translationStyle">
              <NativeSelect
                id="translationStyle"
                className="w-56"
                // Translation Styles only exist next to an original.
                disabled={general.displayMode === 'translation-only'}
                value={general.translationStyle}
                onChange={(e) => save({ translationStyle: e.target.value as TranslationStyle })}
              >
                <NativeSelectOption value="muted">{t('styleMuted')}</NativeSelectOption>
                <NativeSelectOption value="underline">{t('styleUnderline')}</NativeSelectOption>
                <NativeSelectOption value="highlight">{t('styleHighlight')}</NativeSelectOption>
                <NativeSelectOption value="blur">{t('styleBlur')}</NativeSelectOption>
                <NativeSelectOption value="plain">{t('stylePlain')}</NativeSelectOption>
              </NativeSelect>
            </SettingRow>
            <StylePreview mode={general.displayMode} style={general.translationStyle} />
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('selectionTranslation')}</CardTitle>
        </CardHeader>
        <CardContent>
          <SettingRow label={t('selectionTrigger')} htmlFor="selectionTrigger">
            <NativeSelect
              id="selectionTrigger"
              className="w-56"
              value={general.selectionTrigger}
              onChange={(e) =>
                save({ selectionTrigger: e.target.value as GeneralSettings['selectionTrigger'] })
              }
            >
              <NativeSelectOption value="off">{t('triggerOff')}</NativeSelectOption>
              <NativeSelectOption value="button">{t('triggerButton')}</NativeSelectOption>
              <NativeSelectOption value="instant">{t('triggerInstant')}</NativeSelectOption>
              <NativeSelectOption value="modifier">{t('triggerModifier')}</NativeSelectOption>
            </NativeSelect>
          </SettingRow>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('appearance')}</CardTitle>
        </CardHeader>
        <CardContent>
          <SettingRow label={t('theme')} htmlFor="theme">
            <NativeSelect
              id="theme"
              className="w-56"
              value={general.theme}
              onChange={(e) => save({ theme: e.target.value as GeneralSettings['theme'] })}
            >
              <NativeSelectOption value="system">{t('themeSystem')}</NativeSelectOption>
              <NativeSelectOption value="light">{t('themeLight')}</NativeSelectOption>
              <NativeSelectOption value="dark">{t('themeDark')}</NativeSelectOption>
            </NativeSelect>
          </SettingRow>
        </CardContent>
      </Card>

      <ShortcutsCard />
    </div>
  );
}

/** Uses the very stylesheet pages get, so the sample cannot drift from the real thing. */
function StylePreview({ mode, style }: { mode: DisplayMode; style: TranslationStyle }) {
  useEffect(injectPageStyle, []);
  const only = mode === 'translation-only';
  return (
    <div className="rounded-2xl bg-muted/50 px-4 py-3 leading-relaxed">
      {only ? null : t('previewOriginal')}
      {createElement(
        'lt-translation',
        only ? { 'data-lt-only': '' } : { 'data-lt-block': '', 'data-lt-style': style },
        t('previewTranslation'),
      )}
    </div>
  );
}

function ShortcutsCard() {
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({});
  useEffect(() => {
    const load = () =>
      void browser.commands
        .getAll()
        .then((all) =>
          setShortcuts(Object.fromEntries(all.map((c) => [c.name ?? '', c.shortcut ?? '']))),
        );
    load();
    // Shortcuts are edited on the browser's own page; re-read them on the way back.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, []);

  const rows = [
    { name: 'toggle-page', label: t('commandTogglePage') },
    { name: '_execute_action', label: t('commandOpenPopup') },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('shortcuts')}</CardTitle>
        <CardAction>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void browser.tabs.create({ url: 'chrome://extensions/shortcuts' })}
          >
            {t('edit')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-4">
          {rows.map((r) => (
            <SettingRow key={r.name} label={r.label}>
              <kbd className="font-sans text-sm text-muted-foreground">
                {shortcuts[r.name] || t('shortcutUnset')}
              </kbd>
            </SettingRow>
          ))}
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
