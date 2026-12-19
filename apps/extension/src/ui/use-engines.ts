import { browser } from '#imports';
import { useEffect, useState } from 'react';
import { listEngineInfos, type EngineInfo } from '../engine-catalog';

/** Engines available to extension pages (read directly from storage). */
export function useEngines(): EngineInfo[] {
  const [engines, setEngines] = useState<EngineInfo[]>([]);
  useEffect(() => {
    const load = () => void listEngineInfos().then(setEngines);
    load();
    // Engines come from sync storage; ignore e.g. the session-scoped Free MT health writes.
    const onChange = (_: unknown, area: string) => area === 'sync' && load();
    browser.storage.onChanged.addListener(onChange);
    return () => browser.storage.onChanged.removeListener(onChange);
  }, []);
  return engines;
}
