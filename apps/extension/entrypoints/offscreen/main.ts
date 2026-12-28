import { browser } from '#imports';
import {
  getTranslatorApi,
  NEEDS_DOWNLOAD,
  type OffscreenRequest,
  type OffscreenResponse,
} from '@/src/platform/builtin';

/** Close after 5 idle minutes. The timer lives here: the service worker may be gone by then. */
const IDLE_MS = 5 * 60_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
function touch() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => window.close(), IDLE_MS);
}
touch();

/** Hosts Built-in Engine instances; requests per instance run serially (Translator API rule). */
const instances = new Map<string, Promise<{ translate(text: string): Promise<string> }>>();

async function createInstance(source: string, target: string) {
  const api = getTranslatorApi();
  if (!api)
    throw Object.assign(new Error('Translator API is not available'), { code: 'unavailable' });
  const availability = await api.availability({ sourceLanguage: source, targetLanguage: target });
  if (availability !== 'available')
    throw Object.assign(new Error(NEEDS_DOWNLOAD), { code: NEEDS_DOWNLOAD });
  return api.create({ sourceLanguage: source, targetLanguage: target });
}

function getInstance(source: string, target: string) {
  const key = `${source}>${target}`;
  let inst = instances.get(key);
  if (!inst) {
    // Stored before it settles, so concurrent requests share one instance.
    inst = createInstance(source, target);
    instances.set(key, inst);
    inst.catch(() => instances.delete(key));
  }
  return inst;
}

browser.runtime.onMessage.addListener(
  (msg: unknown, _sender, sendResponse: (r: OffscreenResponse) => void) => {
    const req = msg as Partial<OffscreenRequest> | undefined;
    if (req?.lt !== 'offscreen-translate' || !req.source || !req.target || req.text === undefined)
      return;
    const { source, target, text } = req;
    touch();
    getInstance(source, target)
      .then((t) => t.translate(text))
      .then(
        (out) => sendResponse({ text: out }),
        (e: unknown) =>
          sendResponse({
            error: e instanceof Error ? e.message : String(e),
            code: (e as { code?: string }).code,
          }),
      );
    return true;
  },
);
