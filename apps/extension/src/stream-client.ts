import { browser } from '#imports';
import type { BatchMessage, ClientMessage, ServerMessage } from './stream-protocol';
import { TRANSLATE_PORT } from './stream-protocol';

type Handler = (msg: ServerMessage) => void;

export type BatchRequest = Omit<BatchMessage, 'type' | 'batchId'>;

/**
 * Client side of the translate Port. Reconnects lazily; when the service worker goes away
 * mid-batch, every open batch receives onLost so the caller can re-queue its Paragraphs.
 */
export class StreamClient {
  private port?: Browser.runtime.Port;
  private readonly handlers = new Map<string, { onMessage: Handler; onLost: () => void }>();
  private seq = 0;
  private pingTimer?: ReturnType<typeof setInterval>;

  send(req: BatchRequest, onMessage: Handler, onLost: () => void): string {
    const batchId = `${Date.now().toString(36)}-${++this.seq}`;
    this.handlers.set(batchId, { onMessage, onLost });
    try {
      this.connect().postMessage({ type: 'batch', batchId, ...req } satisfies BatchMessage);
    } catch (e) {
      // The extension was updated or reloaded and this content script is orphaned: retrying cannot
      // help, so report errors. Deferred, as the caller does not know the batchId yet.
      this.handlers.delete(batchId);
      const message = e instanceof Error ? e.message : String(e);
      queueMicrotask(() => {
        for (const { id } of req.items)
          onMessage({ type: 'error', batchId, id, code: 'unavailable', message });
        onMessage({ type: 'batch-end', batchId });
      });
    }
    this.updatePing();
    return batchId;
  }

  cancel(batchId: string) {
    if (!this.handlers.delete(batchId)) return;
    this.post({ type: 'cancel', batchId });
    this.updatePing();
  }

  /** Best effort: the port may already be gone, in which case so is the work it refers to. */
  private post(msg: ClientMessage) {
    try {
      this.port?.postMessage(msg);
    } catch {
      this.port = undefined;
    }
  }

  cancelAll() {
    for (const id of this.handlers.keys()) this.cancel(id);
  }

  dispose() {
    this.handlers.clear();
    this.port?.disconnect();
    this.port = undefined;
    this.updatePing();
  }

  private connect(): Browser.runtime.Port {
    if (this.port) return this.port;
    const port = browser.runtime.connect({ name: TRANSLATE_PORT });
    port.onMessage.addListener((raw: ServerMessage) => {
      const h = this.handlers.get(raw.batchId);
      if (!h) return;
      if (raw.type === 'batch-end') {
        this.handlers.delete(raw.batchId);
        this.updatePing();
      }
      h.onMessage(raw);
    });
    port.onDisconnect.addListener(() => {
      this.port = undefined;
      const lost = [...this.handlers.values()];
      this.handlers.clear();
      this.updatePing();
      for (const h of lost) h.onLost();
    });
    this.port = port;
    return port;
  }

  /** Incoming messages keep the MV3 service worker alive during long AI streams. */
  private updatePing() {
    if (this.handlers.size && !this.pingTimer) {
      this.pingTimer = setInterval(() => this.post({ type: 'ping' }), 20_000);
    } else if (!this.handlers.size && this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = undefined;
    }
  }
}
