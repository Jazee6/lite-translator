import { useCallback, useState } from 'react';
import { builtinLang } from '@lite/engines';
import { getTranslatorApi } from '../platform/builtin';

/** Download a Built-in Engine language pack; must run from a click (user activation). */
export function useBuiltinDownload() {
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState<string>();

  const download = useCallback(async (source: string | undefined, target: string) => {
    const api = getTranslatorApi();
    const s = builtinLang(source);
    const t = builtinLang(target);
    if (!api || !s || !t) {
      setError('unavailable');
      return false;
    }
    setError(undefined);
    setProgress(0);
    try {
      const translator = await api.create({
        sourceLanguage: s,
        targetLanguage: t,
        monitor(m) {
          m.addEventListener('downloadprogress', (e) =>
            setProgress(Math.round(((e as ProgressEvent).loaded ?? 0) * 100)),
          );
        },
      });
      translator.destroy();
      setProgress(100);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setProgress(undefined);
      return false;
    }
  }, []);

  return { progress, error, download };
}
