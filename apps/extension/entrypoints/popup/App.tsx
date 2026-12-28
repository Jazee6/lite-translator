import { browser } from '#imports';
import {
  isSameLanguage,
  matchSiteRule,
  setSiteRule,
  type AutoTranslateRules,
  type SiteRule,
} from '@lite/core';
import { Alert, AlertDescription } from '@lite/ui/components/alert';
import { Button } from '@lite/ui/components/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@lite/ui/components/empty';
import { FieldGroup } from '@lite/ui/components/field';
import { Progress } from '@lite/ui/components/progress';
import { Separator } from '@lite/ui/components/separator';
import { Skeleton } from '@lite/ui/components/skeleton';
import { Spinner } from '@lite/ui/components/spinner';
import { Switch } from '@lite/ui/components/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@lite/ui/components/tabs';
import { Toaster } from '@lite/ui/components/toast';
import { ToggleGroup, ToggleGroupItem } from '@lite/ui/components/toggle-group';
import { GlobeLockIcon, LanguagesIcon, PanelRightIcon, SettingsIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { t } from '@/src/i18n';
import { languageLabel } from '@/src/languages';
import { sendMessage, type PageState } from '@/src/messaging';
import { getAutoRules, updateAutoRules, type DisplayMode } from '@/src/settings';
import { EngineSelect } from '@/src/ui/EngineSelect';
import { LanguageSelect } from '@/src/ui/LanguageSelect';
import { QuickTranslate } from '@/src/ui/QuickTranslate';
import { SettingRow } from '@/src/ui/SettingRow';
import { toastSaveFailed } from '@/src/ui/form';
import { useBuiltinDownload } from '@/src/ui/use-builtin-download';
import { useEngines } from '@/src/ui/use-engines';
import { useGeneral } from '@/src/ui/use-general';
import { GithubLink } from '@/src/ui/GithubLink';
import { IconButton } from '@/src/ui/IconButton';

export function App() {
  const engines = useEngines();
  const [tab, setTab] = useState<Browser.tabs.Tab>();
  const [page, setPage] = useState<PageState | null>();
  const { general, update } = useGeneral();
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
      setRules(await getAutoRules());
      if (active?.id !== undefined) await refreshPage(active.id);
      else setPage(null);
    })();
  }, [refreshPage]);

  useEffect(() => {
    // Not only while "translating": paragraphs queue up shortly after the start and on scroll.
    if (tab?.id === undefined || (page?.status ?? 'idle') === 'idle') return;
    const timer = setInterval(() => void refreshPage(tab.id!), 700);
    return () => clearInterval(timer);
  }, [tab?.id, page?.status, refreshPage]);

  if (!general || !rules || page === undefined)
    return (
      <div className="flex w-88 flex-col gap-4 p-4">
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
  const saveRules = (change: (rules: AutoTranslateRules) => AutoTranslateRules) =>
    void updateAutoRules(change).then(setRules, toastSaveFailed);

  const label = (id: string) => engines.find((e) => e.id === id)?.label ?? id;
  const translating = page.status === 'translating';
  // A rule also covers subdomains, so name the site whose rule is shown and edited here.
  const siteRule = matchSiteRule(rules, hostname);
  const site = siteRule?.site ?? hostname;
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
        <SettingRow label={t('engine')} htmlFor="engine">
          <EngineSelect
            id="engine"
            className="w-52"
            engines={engines}
            value={general.defaultEngineId}
            onChange={(e) => void changeEngine(e.target.value).catch(toastSaveFailed)}
          />
        </SettingRow>
        <SettingRow label={t('targetLanguage')} htmlFor="target">
          <LanguageSelect
            id="target"
            className="w-52"
            value={general.targetLang}
            onChange={(e) => void changeTarget(e.target.value).catch(toastSaveFailed)}
          />
        </SettingRow>
        <SettingRow label={t('displayMode')}>
          <ToggleGroup
            variant="outline"
            spacing={0}
            aria-label={t('displayMode')}
            value={[general.displayMode]}
            onValueChange={(v: string[]) => {
              const mode = v[0] as DisplayMode | undefined;
              if (mode) void changeMode(mode).catch(toastSaveFailed);
            }}
          >
            <ToggleGroupItem value="bilingual">{t('bilingual')}</ToggleGroupItem>
            <ToggleGroupItem value="translation-only">{t('translationOnly')}</ToggleGroupItem>
          </ToggleGroup>
        </SettingRow>
      </FieldGroup>

      {hostname || page.sourceLang ? (
        <>
          <Separator />
          <FieldGroup className="gap-3">
            <h2 className="text-xs font-medium text-muted-foreground">{t('navRules')}</h2>
            {hostname ? (
              <SettingRow label={site}>
                <ToggleGroup
                  variant="outline"
                  spacing={0}
                  aria-label={t('autoTranslateSite', site)}
                  value={[siteRule?.rule ?? 'default']}
                  onValueChange={(v: string[]) => {
                    const rule = v[0] as SiteRule | 'default' | undefined;
                    if (rule)
                      saveRules((r) => setSiteRule(r, site, rule === 'default' ? undefined : rule));
                  }}
                >
                  <ToggleGroupItem value="default">{t('ruleDefault')}</ToggleGroupItem>
                  <ToggleGroupItem value="always">{t('ruleAlways')}</ToggleGroupItem>
                  <ToggleGroupItem value="never">{t('ruleNever')}</ToggleGroupItem>
                </ToggleGroup>
              </SettingRow>
            ) : null}
            {page.sourceLang ? (
              <SettingRow
                label={t('alwaysTranslateLanguage', languageLabel(page.sourceLang))}
                htmlFor="always-lang"
              >
                <Switch
                  id="always-lang"
                  checked={langAlways}
                  onCheckedChange={(on: boolean) =>
                    saveRules((r) => ({
                      ...r,
                      alwaysLanguages: [
                        ...r.alwaysLanguages.filter((l) => !isSameLanguage(l, page.sourceLang)),
                        ...(on ? [page.sourceLang!] : []),
                      ],
                    }))
                  }
                />
              </SettingRow>
            ) : null}
          </FieldGroup>
        </>
      ) : null}
    </PopupShell>
  );
}

/** Header plus the Page/Quick Translation tabs; `children` is the Page Translation tab. */
function PopupShell({ tabId, children }: { tabId?: number; children: ReactNode }) {
  return (
    <div className="flex w-88 flex-col gap-4 p-4">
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
