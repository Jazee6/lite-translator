import { useCallback, useEffect, useState } from 'react';
import { getGeneral, patchGeneral, watchGeneral, type GeneralSettings } from '../settings';

/** General settings, kept in step with changes made in other extension pages. */
export function useGeneral() {
  const [general, setGeneral] = useState<GeneralSettings>();
  useEffect(() => {
    const load = () => void getGeneral().then(setGeneral);
    load();
    return watchGeneral(load);
  }, []);
  /** Applies at once; rejects and rolls back when storage refuses the write. */
  const update = useCallback(async (patch: Partial<GeneralSettings>) => {
    setGeneral((g) => g && { ...g, ...patch });
    try {
      await patchGeneral(patch);
    } catch (e) {
      setGeneral(await getGeneral());
      throw e;
    }
  }, []);
  return { general, update };
}
