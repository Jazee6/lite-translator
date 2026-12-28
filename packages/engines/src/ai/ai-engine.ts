import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { EngineError, type Engine, type TranslateRequest } from '@lite/core';
import { APICallError, streamText, type LanguageModel } from 'ai';
import { codeForStatus, toEngineError } from '../http.ts';
import { translateWithModel, type TextStreamRunner } from './stream-batch.ts';

export type Protocol = 'openai-compatible' | 'anthropic' | 'gemini';

export interface ProviderConfig {
  id: string;
  name: string;
  protocol: Protocol;
  baseURL: string;
  apiKey: string;
  headers?: Record<string, string>;
}

function createLanguageModel(p: ProviderConfig, modelId: string): LanguageModel {
  const baseURL = p.baseURL.trim().replace(/\/$/, '') || undefined;
  switch (p.protocol) {
    case 'anthropic':
      return createAnthropic({
        apiKey: p.apiKey,
        baseURL,
        // Requests from an extension carry Origin: chrome-extension://…, which Anthropic rejects without it.
        headers: { 'anthropic-dangerous-direct-browser-access': 'true', ...p.headers },
      })(modelId);
    case 'gemini':
      return createGoogleGenerativeAI({ apiKey: p.apiKey, baseURL, headers: p.headers })(modelId);
    default:
      if (!baseURL)
        throw new EngineError('bad-request', 'OpenAI-compatible providers need a base URL');
      return createOpenAICompatible({
        name: p.name || p.id,
        apiKey: p.apiKey,
        baseURL,
        headers: p.headers,
      })(modelId);
  }
}

export function aiEngineId(providerId: string, modelId: string): string {
  return `ai:${providerId}/${modelId}`;
}

function mapAiError(e: unknown): EngineError {
  if (APICallError.isInstance(e)) {
    return new EngineError(
      e.statusCode ? codeForStatus(e.statusCode) : 'network',
      e.message,
      e.statusCode,
    );
  }
  return toEngineError(e);
}

/** Give up on a model that has sent nothing for this long; it holds a concurrency slot. */
const IDLE_TIMEOUT_MS = 60_000;

/** Finish reasons that leave the output cut short. */
const INCOMPLETE = new Set(['length', 'content-filter', 'interrupted', 'error']);

function createStreamRunner(model: LanguageModel, idleMs: number): TextStreamRunner {
  return async function* (instructions, prompt, signal) {
    const result = streamText({
      model,
      instructions,
      prompt,
      abortSignal: signal,
      maxRetries: 1,
      timeout: { firstChunkMs: idleMs, chunkMs: idleMs },
    });
    try {
      for await (const part of result.stream) {
        if (part.type === 'text-delta') yield part.text;
        else if (part.type === 'error') throw mapAiError(part.error);
        else if (part.type === 'abort') throw new EngineError('aborted', 'Aborted');
        else if (part.type === 'finish' && INCOMPLETE.has(part.finishReason))
          throw new EngineError('truncated', `Incomplete output (${part.finishReason})`);
      }
    } catch (e) {
      const error = mapAiError(e);
      // The SDK reports its own timeout as an abort too.
      if (error.code === 'aborted' && !signal.aborted)
        throw new EngineError('network', 'The model stopped responding');
      throw error;
    }
  };
}

/** AI Engine = Provider + model. */
export function createAiEngine(
  provider: ProviderConfig,
  modelId: string,
  idleMs = IDLE_TIMEOUT_MS,
): Engine {
  const run = createStreamRunner(createLanguageModel(provider, modelId), idleMs);
  return {
    id: aiEngineId(provider.id, modelId),
    kind: 'ai',
    capabilities: {
      maxBatchItems: 20,
      maxBatchChars: 4_000,
      maxItemChars: 8_000,
    },
    translate: (req: TranslateRequest) => translateWithModel(req, run),
  };
}
