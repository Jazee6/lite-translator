import { browser } from '#imports';
import { isSameLanguage, siteMatches } from '@lite/core';
import { Alert, AlertDescription } from '@lite/ui/components/alert';
import { Button } from '@lite/ui/components/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@lite/ui/components/empty';
import { Field, FieldGroup, FieldLabel } from '@lite/ui/components/field';
import { Label } from '@lite/ui/components/label';
import { Progress } from '@lite/ui/components/progress';
import { Separator } from '@lite/ui/components/separator';
import { Skeleton } from '@lite/ui/components/skeleton';
import { Spinner } from '@lite/ui/components/spinner';
import { Switch } from '@lite/ui/components/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@lite/ui/components/tabs';
import { toast, Toaster } from '@lite/ui/components/toast';
import { ToggleGroup, ToggleGroupItem } from '@lite/ui/components/toggle-group';
import { GlobeLockIcon, LanguagesIcon, PanelRightIcon, SettingsIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { t } from '@/src/i18n';
import { languageLabel } from '@/src/languages';
import { sendMessage, type PageState } from '@/src/messaging';
import {
  getAutoRules,
  getGeneral,
  patchGeneral,
  setAutoRules,
  watchGeneral,
  type DisplayMode,
  type GeneralSettings,
} from '@/src/settings';
import type { AutoTranslateRules } from '@lite/core';
import { EngineSelect } from '@/src/ui/EngineSelect';
import { LanguageSelect } from '@/src/ui/LanguageSelect';
import { QuickTranslate } from '@/src/ui/QuickTranslate';
import { useBuiltinDownload } from '@/src/ui/use-builtin-download';
import { useEngines } from '@/src/ui/use-engines';
import { GithubLink } from '@/src/ui/GithubLink';
import { IconButton } from '@/src/ui/IconButton';

export function App() {
  const engines = useEngines();
  const [tab, setTab] = useState<Browser.tabs.Tab>();
  const [page, setPage] = useState<PageState | null>();
  const [general, setGeneral] = useState<GeneralSettings>();
  const [rules, setRules] = useState<AutoTranslateRules>();
  const builtin = useBuiltinDownload();
  const hostname = tab?.url ? new URL(tab.url).hostname : '';

  const refreshPage = useCallback(async (tabId: number) => {
    try {
      setPage(await sendMessage('getPageState', undefined, tabId));
    } catch {
      setPage(null);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const [active] = await browser.tabs.query({ active: true, currentWindow: true });
      setTab(active);
      setGeneral(await getGeneral());
      setRules(await getAutoRules());
      if (active?.id !== undefined) await refreshPage(active.id);
      else setPage(null);
    })();
  }, [refreshPage]);

  // The Quick tab can change the Target Language while the Page tab is unmounted.
  useEffect(() => watchGeneral(() => void getGeneral().then(setGeneral)), []);

  useEffect(() => {
    if (tab?.id === undefined || page?.status !== 'translating') return;
    const timer = setInterval(() => void refreshPage(tab.id!), 700);
    return () => clearInterval(timer);
  }, [tab?.id, page?.status, refreshPage]);

  if (!general || !rules || page === undefined)
    return (
      <div className="flex w-80 flex-col gap-4 p-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-9" />
        <Skeleton className="h-40" />
      </div>
    );

  if (page === null || tab?.id === undefined) {
    return (
      <PopupShell tabId={tab?.id}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GlobeLockIcon />
            </EmptyMedia>
            <EmptyTitle>{t('pageUnavailable')}</EmptyTitle>
            <EmptyDescription>{t('pageUnavailableHint')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </PopupShell>
    );
  }
  const tabId = tab.id;

  // The content script is gone when the tab navigated or the extension reloaded since the
  // popup opened: show "page unavailable" rather than doing nothing.
  const send = (p: Promise<PageState>) => p.then(setPage, () => setPage(null));
  // Storage writes can fail (e.g. the sync quota); every handler below ends in this catch.
  const saveFailed = (e: unknown) =>
    toast.add({
      title: t('saveFailed', e instanceof Error ? e.message : String(e)),
      type: 'error',
    });
  const update = async (patch: Partial<GeneralSettings>) => setGeneral(await patchGeneral(patch));
  const toggle = () =>
    send(sendMessage('togglePage', { engineId: general.defaultEngineId }, tabId));
  const changeEngine = async (engineId: string) => {
    await update({ defaultEngineId: engineId });
    if (page.status !== 'idle') await send(sendMessage('restartPage', { engineId }, tabId));
  };
  const changeTarget = async (targetLang: string) => {
    await update({ targetLang });
    if (page.status !== 'idle')
      await send(sendMessage('restartPage', { engineId: general.defaultEngineId }, tabId));
  };
  const changeMode = async (mode: DisplayMode) => {
    await update({ displayMode: mode });
    await send(sendMessage('setDisplayMode', mode, tabId));
  };
  const toggleRule = async (list: keyof AutoTranslateRules, value: string, on: boolean) => {
    const next = {
      ...rules,
      [list]: on
        ? [...rules[list], value]
        : rules[list].filter(
            (v) =>
              !(list === 'alwaysLanguages' ? isSameLanguage(v, value) : siteMatches(hostname, v)),
          ),
    };
    if (on && list === 'alwaysSites')
      next.neverSites = next.neverSites.filter((v) => !siteMatches(hostname, v));
    if (on && list === 'neverSites')
      next.alwaysSites = next.alwaysSites.filter((v) => !siteMatches(hostname, v));
    await setAutoRules(next);
    setRules(next);
  };

  const label = (id: string) => engines.find((e) => e.id === id)?.label ?? id;
  const translating = page.status === 'translating';
  const always = rules.alwaysSites.some((s) => siteMatches(hostname, s));
  const never = rules.neverSites.some((s) => siteMatches(hostname, s));
  const langAlways = rules.alwaysLanguages.some((l) => isSameLanguage(l, page.sourceLang));

  return (
    <PopupShell tabId={tabId}>
      <div className="flex flex-col gap-2">
        <Button onClick={() => void toggle()}>
          {translating ? <Spinner /> : null}
          {page.status === 'idle' ? t('translatePage') : t('showOriginal')}
        </Button>
        {page.status !== 'idle' && page.total > 0 ? (
          <p className="text-center text-xs text-muted-foreground">
            {t('progress', [String(page.done), String(page.total)])}
          </p>
        ) : null}
      </div>

      {page.fallback ? (
        <Alert>
          <AlertDescription>
            {t('fallbackNotice', [label(page.fallback.from), label(page.fallback.to)])}
          </AlertDescription>
        </Alert>
      ) : null}

      {page.builtinNeedsDownload ? (
        <Alert>
          <AlertDescription className="flex flex-col gap-2">
            {t('builtinNeedsDownload')}
            {builtin.progress !== undefined ? <Progress value={builtin.progress} /> : null}
            <Button
              size="sm"
              variant="outline"
              disabled={builtin.progress !== undefined && builtin.progress < 100}
              onClick={() =>
                void builtin
                  .download(page.builtinSourceLang, general.targetLang)
                  .then(async (ok) => {
                    if (ok) await send(sendMessage('restartPage', { engineId: 'builtin' }, tabId));
                  })
              }
            >
              {t('downloadLanguagePack')}
            </Button>
            {builtin.error ? (
              <span className="text-destructive">
                {builtin.error === 'unavailable' ? t('builtinUnavailable') : builtin.error}
              </span>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="engine">{t('engine')}</FieldLabel>
          <EngineSelect
            id="engine"
            className="w-full"
            engines={engines}
            value={general.defaultEngineId}
            onChange={(e) => void changeEngine(e.target.value).catch(saveFailed)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="target">{t('targetLanguage')}</FieldLabel>
          <LanguageSelect
            id="target"
            className="w-full"
            value={general.targetLang}
            onChange={(e) => void changeTarget(e.target.value).catch(saveFailed)}
          />
        </Field>
        <Field>
          <FieldLabel>{t('displayMode')}</FieldLabel>
          <ToggleGroup
            variant="outline"
            className="w-full"
            value={[general.displayMode]}
            onValueChange={(v: string[]) => {
              const mode = v[0] as DisplayMode | undefined;
              if (mode) void changeMode(mode).catch(saveFailed);
            }}
          >
            <ToggleGroupItem value="bilingual" className="flex-1">
              {t('bilingual')}
            </ToggleGroupItem>
            <ToggleGroupItem value="translation-only" className="flex-1">
              {t('translationOnly')}
            </ToggleGroupItem>
          </ToggleGroup>
        </Field>
      </FieldGroup>

      <Separator />

      <div className="flex flex-col gap-3">
        <RuleSwitch
          id="always-site"
          label={t('alwaysTranslateSite')}
          checked={always}
          onChange={(on) => void toggleRule('alwaysSites', hostname, on).catch(saveFailed)}
        />
        <RuleSwitch
          id="never-site"
          label={t('neverTranslateSite')}
          checked={never}
          onChange={(on) => void toggleRule('neverSites', hostname, on).catch(saveFailed)}
        />
        {page.sourceLang ? (
          <RuleSwitch
            id="always-lang"
            label={t('alwaysTranslateLanguage', languageLabel(page.sourceLang))}
            checked={langAlways}
            onChange={(on) =>
              void toggleRule('alwaysLanguages', page.sourceLang!, on).catch(saveFailed)
            }
          />
        ) : null}
      </div>
    </PopupShell>
  );
}

/** Header plus the Page/Quick Translation tabs; `children` is the Page Translation tab. */
function PopupShell({ tabId, children }: { tabId?: number; children: ReactNode }) {
  return (
    <div className="flex w-80 flex-col gap-4 p-4">
      <header className="flex items-center gap-2">
        <LanguagesIcon className="size-4" />
        <h1 className="flex-1 text-sm font-semibold">{t('extName')}</h1>
        <IconButton
          size="icon-sm"
          variant="ghost"
          label={t('openSidePanel')}
          tooltip={t('openSidePanel')}
          onClick={() =>
            void (
              tabId === undefined
                ? browser.windows
                    .getCurrent()
                    .then((w) => browser.sidePanel.open({ windowId: w.id! }))
                : browser.sidePanel.open({ tabId })
            ).then(() => window.close())
          }
        >
          <PanelRightIcon />
        </IconButton>
        <IconButton
          size="icon-sm"
          variant="ghost"
          label={t('settings')}
          onClick={() => void browser.runtime.openOptionsPage()}
        >
          <SettingsIcon />
        </IconButton>
        <GithubLink />
      </header>
      <Tabs defaultValue="page">
        <TabsList className="w-full">
          <TabsTrigger value="page">{t('tabPage')}</TabsTrigger>
          <TabsTrigger value="quick">{t('tabQuick')}</TabsTrigger>
        </TabsList>
        <TabsContent value="page" className="flex flex-col gap-4 pt-2">
          {children}
        </TabsContent>
        <TabsContent value="quick">
          <QuickTranslate />
        </TabsContent>
      </Tabs>
      <Toaster />
    </div>
  );
}

function RuleSwitch({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="flex-1 font-normal">
        {label}
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
