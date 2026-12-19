import '@lite/ui/globals.css';
import { TooltipProvider } from '@lite/ui/components/tooltip';
import { createRoot } from 'react-dom/client';
import type { ReactNode } from 'react';
import { getGeneral, watchGeneral } from '../settings';
import { followTheme } from './theme';

/** Last applied theme, read synchronously so the page does not flash the wrong scheme. */
const THEME_KEY = 'lt-theme';

/** Mount an extension page; follows the Theme setting. */
export function mountPage(node: ReactNode) {
  const saved = localStorage.getItem(THEME_KEY);
  const setTheme = followTheme(
    document.documentElement,
    saved === 'light' || saved === 'dark' ? saved : 'system',
  );
  const sync = () =>
    void getGeneral().then((g) => {
      localStorage.setItem(THEME_KEY, g.theme);
      setTheme(g.theme);
    });
  sync();
  watchGeneral(sync);
  createRoot(document.getElementById('root')!).render(<TooltipProvider>{node}</TooltipProvider>);
}
