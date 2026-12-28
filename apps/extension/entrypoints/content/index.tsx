import { TooltipProvider } from '@lite/ui/components/tooltip';
import { createRoot } from 'react-dom/client';
import { PortalContainer } from '@/src/ui/IconButton';
import { PageTranslator } from '@/src/content/page-translator';
import { detectPageLanguage } from '@/src/content/lang-detect';
import { SelectionApp } from '@/src/content/selection/SelectionApp';
import { hoistPropertyRules } from '@/src/content/shadow-property-fix';
import { onMessage, sendMessage, type ContentConfig } from '@/src/messaging';
import type { Theme } from '@/src/settings';
import { followTheme } from '@/src/ui/theme';
import './style.css';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  cssInjectionMode: 'ui',
  async main(ctx) {
    const page = new PageTranslator();
    let sourceLang: string | undefined;
    let config: ContentConfig | undefined;
    let setTheme: ((theme: Theme) => void) | undefined;
    const refresh = async () => {
      config = await sendMessage('getContentConfig', { hostname: location.hostname, sourceLang });
      setTheme?.(config.theme);
      return config;
    };

    const report = () =>
      void sendMessage('pageActiveChanged', page.status !== 'idle').catch(() => {});

    const start = async (engineId?: string) => {
      // A single-page app may have moved on to other content; our own translations must not count.
      if (page.status === 'idle') sourceLang = await detectPageLanguage();
      const c = await refresh();
      page.start({
        sourceLang,
        targetLang: c.targetLang,
        engineId: engineId ?? c.defaultEngineId,
        displayMode: c.displayMode,
        style: c.translationStyle,
      });
      report();
    };

    onMessage('togglePage', async ({ data }) => {
      if (page.status === 'idle') await start(data?.engineId);
      else {
        page.stop();
        report();
      }
      return page.state();
    });
    onMessage('restartPage', async ({ data }) => {
      await start(data.engineId);
      return page.state();
    });
    onMessage('getPageState', () => page.state());
    onMessage('configChanged', async () => {
      page.setStyle((await refresh()).translationStyle);
    });
    onMessage('setDisplayMode', ({ data }) => {
      page.setDisplayMode(data);
      return page.state();
    });

    sourceLang = await detectPageLanguage();
    const initial = await refresh();
    if (initial.autoDecision === 'always') await start();
    else report();

    const ui = await createShadowRootUi(ctx, {
      name: 'lite-translator-ui',
      position: 'inline',
      anchor: 'body',
      append: 'last',
      onMount(container, shadow, shadowHost) {
        hoistPropertyRules(shadow);
        const app = document.createElement('div');
        // WXT resets the host with `all: initial !important`, so the stacking context lives here:
        // above the page, and tooltips portalled into it stack above the panel. Viewport-wide so
        // popups have room to lay out, zero-height so it never intercepts page clicks.
        Object.assign(app.style, {
          position: 'fixed',
          top: '0',
          left: '0',
          right: '0',
          height: '0',
          zIndex: '2147483647',
        });
        setTheme = followTheme(app, initial.theme);
        container.append(app);
        const root = createRoot(app);
        root.render(
          <TooltipProvider>
            <PortalContainer value={app}>
              <SelectionApp host={shadowHost} getConfig={() => config ?? initial} />
            </PortalContainer>
          </TooltipProvider>,
        );
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
    ctx.onInvalidated(() => page.stop());
  },
});
