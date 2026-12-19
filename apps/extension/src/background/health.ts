import { storage } from '#imports';

export interface FreeHealth {
  at: number;
  message: string;
}

/** Last failure of each Free MT engine, for the settings page (browser-session scoped). */
export const freeHealthItem = storage.defineItem<Record<string, FreeHealth>>('session:freeHealth', {
  fallback: {},
});

export async function recordFreeFailure(engineId: string, message: string) {
  const all = await freeHealthItem.getValue();
  await freeHealthItem.setValue({
    ...all,
    [engineId]: { at: Date.now(), message: message.slice(0, 200) },
  });
}
