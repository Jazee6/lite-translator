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

function createStreamRunner(model: LanguageModel): TextStreamRunner {
  return async function* (instructions, prompt, signal) {
    const result = streamText({
      model,
      instructions,
      prompt,
      abortSignal: signal,
      maxRetries: 1,
      temperature: 0.2,
    });
    try {
      for await (const part of result.stream) {
        if (part.type === 'text-delta') yield part.text;
        else if (part.type === 'error') throw mapAiError(part.error);
        else if (part.type === 'abort') throw new EngineError('aborted', 'Aborted');
      }
    } catch (e) {
      throw mapAiError(e);
    }
  };
}

/** AI Engine = Provider + model. */
export function createAiEngine(provider: ProviderConfig, modelId: string): Engine {
  const run = createStreamRunner(createLanguageModel(provider, modelId));
  return {
    id: aiEngineId(provider.id, modelId),
    kind: 'ai',
    capabilities: {
      html: false,
      maxBatchItems: 20,
      maxBatchChars: 4_000,
      termList: true,
      placeholderEncoding: 'xml',
    },
    translate: (req: TranslateRequest) => translateWithModel(req, run),
  };
}
