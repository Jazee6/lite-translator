import * as v from 'valibot';

/** Long-lived Port used for every streamed translation (architecture.md §8). */
export const TRANSLATE_PORT = 'translate';

export const SceneSchema = v.picklist(['page', 'selection', 'quick']);
export type Scene = v.InferOutput<typeof SceneSchema>;

/** A sanity bound only: Engines translate long text in pieces. */
const ItemSchema = v.object({ id: v.string(), text: v.pipe(v.string(), v.maxLength(200_000)) });

export const ClientMessageSchema = v.variant('type', [
  v.object({
    type: v.literal('batch'),
    batchId: v.string(),
    scene: SceneSchema,
    engineId: v.optional(v.string()),
    items: v.pipe(v.array(ItemSchema), v.maxLength(200)),
    sourceLang: v.optional(v.string()),
    targetLang: v.optional(v.string()),
    pageContext: v.optional(
      v.object({
        title: v.optional(v.string()),
        siteName: v.optional(v.string()),
        summary: v.optional(v.string()),
      }),
    ),
  }),
  v.object({ type: v.literal('cancel'), batchId: v.string() }),
  v.object({ type: v.literal('ping') }),
]);
/** Just enough of a batch to report that it was rejected. */
export const BatchEnvelopeSchema = v.object({
  batchId: v.string(),
  items: v.array(v.object({ id: v.string() })),
});
export type ClientMessage = v.InferOutput<typeof ClientMessageSchema>;
export type BatchMessage = Extract<ClientMessage, { type: 'batch' }>;

export type ServerMessage =
  | { type: 'delta'; batchId: string; id: string; text: string }
  | { type: 'done'; batchId: string; id: string; text: string; engineId: string }
  | { type: 'error'; batchId: string; id: string; code: string; message: string }
  | { type: 'fallback'; batchId: string; from: string; to: string }
  | { type: 'batch-end'; batchId: string };
