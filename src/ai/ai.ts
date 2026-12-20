import { createAnthropic } from '@ai-sdk/anthropic';
import {
  APICallError,
  LoadAPIKeyError,
  NoObjectGeneratedError,
  RetryError,
  wrapLanguageModel,
  type LanguageModelUsage,
} from 'ai';

import { env } from '../config/env.js';
import { takeAiCall } from './budget.js';

/**
 * Provider IA (clé lue depuis la config validée, jamais exposée), erreurs normalisées
 * et calcul du coût (miroir de fluid-web/src/lib/ai).
 */

let provider: ReturnType<typeof createAnthropic> | null = null;

export function aiModel() {
  const { ANTHROPIC_API_KEY, AI_MODEL } = env();
  if (!ANTHROPIC_API_KEY) {
    throw new AiError('config', 'ANTHROPIC_API_KEY manquante.');
  }
  provider ??= createAnthropic({ apiKey: ANTHROPIC_API_KEY });
  return wrapLanguageModel({
    model: provider(AI_MODEL),
    middleware: {
      specificationVersion: 'v4',
      wrapGenerate: async ({ doGenerate }) => {
        if (!(await takeAiCall()))
          throw new AiError('rate_limited', 'plafond quotidien atteint');
        return doGenerate();
      },
    },
  });
}

// ─── Erreurs ─────────────────────────────────────────────────

export type AiErrorCode =
  | 'timeout'
  | 'rate_limited'
  | 'overloaded'
  | 'refused'
  | 'invalid_response'
  | 'config'
  | 'unknown';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AiError';
  }
}

export function classifyAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (LoadAPIKeyError.isInstance(cause)) {
    return new AiError('config', 'ANTHROPIC_API_KEY manquante.', { cause });
  }
  if (NoObjectGeneratedError.isInstance(cause)) {
    return new AiError('invalid_response', cause.message, { cause });
  }
  if (APICallError.isInstance(cause)) {
    const status = cause.statusCode ?? 0;
    if (status === 429)
      return new AiError('rate_limited', cause.message, { cause });
    if (status === 529 || status >= 500)
      return new AiError('overloaded', cause.message, { cause });
    if (status === 401 || status === 403)
      return new AiError('config', cause.message, { cause });
    if (/credit balance/i.test(cause.message)) {
      return new AiError('config', cause.message, { cause });
    }
    return new AiError('unknown', cause.message, { cause });
  }
  if (
    cause instanceof Error &&
    (cause.name === 'TimeoutError' || cause.name === 'AbortError')
  ) {
    return new AiError('timeout', cause.message, { cause });
  }
  const message = cause instanceof Error ? cause.message : String(cause);
  return new AiError('unknown', message, { cause });
}

// ─── Coût ────────────────────────────────────────────────────

/** Prix en dollars par million de tokens (mêmes tarifs que fluid-web/src/lib/ai/pricing.ts). */
const PRICES: Record<
  string,
  { input: number; output: number; cacheRead: number; cacheWrite: number }
> = {
  'claude-sonnet-5-5': {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
  },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
  },
  'claude-haiku-4-5': {
    input: 1,
    output: 5,
    cacheRead: 0.1,
    cacheWrite: 1.25,
  },
};

export type AiUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number | null;
  latencyMs: number;
};

export function summarizeUsage(
  model: string,
  usage: LanguageModelUsage,
  latencyMs: number,
): AiUsage {
  const inputTokens = usage.inputTokens ?? 0;
  const outputTokens = usage.outputTokens ?? 0;
  const cacheReadTokens = usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const cacheWriteTokens = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
  const inputNoCache =
    usage.inputTokenDetails?.noCacheTokens ??
    Math.max(0, inputTokens - cacheReadTokens - cacheWriteTokens);
  const price = PRICES[model] ?? PRICES[model.replace(/-\d{8}$/, '')];
  const costUsd = price
    ? Math.round(
        ((inputNoCache * price.input +
          cacheReadTokens * price.cacheRead +
          cacheWriteTokens * price.cacheWrite +
          outputTokens * price.output) /
          1_000_000) *
          1e6,
      ) / 1e6
    : null;
  return {
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    costUsd,
    latencyMs: Math.round(latencyMs),
  };
}

// ─── Mises en avant (**…**) ──────────────────────────────────

const MARKER = /\*\*(.+?)\*\*/g;

/** Garde au plus `max` mises en avant ; les suivantes redeviennent du texte normal. */
export function limitHighlights(text: string, max: number): string {
  let count = 0;
  const kept = text.replace(MARKER, (whole, inner: string) =>
    ++count <= max ? whole : inner,
  );
  // Astérisques orphelins (marqueur mal fermé) : retirés hors des paires valides.
  return kept
    .split(MARKER)
    .map((part, index) =>
      index % 2 === 1 ? `**${part}**` : part.replace(/\*+/g, ''),
    )
    .join('');
}

export function stripHighlights(text: string): string {
  return text.replace(MARKER, '$1').replace(/\*+/g, '');
}
