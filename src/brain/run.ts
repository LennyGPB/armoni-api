import { isStepCount, streamText, type ModelMessage } from 'ai';

import { aiModel } from '../ai/ai.js';
import { env } from '../config/env.js';
import { AiError, classifyAiError } from '../ai/ai.js';
import { summarizeUsage, type AiUsage } from '../ai/ai.js';
import type { ToneKey } from '../profile/options.js';

import { pickSources, stripRefs, unknownNumbers } from './answer.js';
import type { BrainDataset } from './dataset.js';
import { BRAIN_RULES, brainContext } from './prompt.js';
import {
  buildBrainTools,
  SourceRegistry,
  type BrainSource,
  type ProposedInstruction,
} from './tools.js';

export type BrainEvent =
  | { type: 'status'; tool: string }
  | { type: 'text'; text: string }
  /** Le texte d'une étape intermédiaire (avant d'autres outils) est remplacé par la suite. */
  | { type: 'reset' };

export type BrainTurn = { role: 'user' | 'assistant'; content: string };

export type BrainAnswer = {
  text: string;
  sources: BrainSource[];
  actions: ProposedInstruction[];
  usage: AiUsage;
  /** Pour l'eval et les journaux. */
  toolCalls: string[];
  toolOutputs: unknown[];
  unknownNumbers: number[];
};

/** Nombre d'allers-retours modèle ↔ outils au maximum pour une question. */
const MAX_STEPS = 6;

const CACHED = { anthropic: { cacheControl: { type: 'ephemeral' } } } as const;

/**
 * Répond à une question : le modèle appelle les outils (calculés par l'app), le texte arrive
 * en flux (`emit`), puis la réponse finale est nettoyée (renvois → sources) et vérifiée.
 */
export async function runBrain(input: {
  ds: BrainDataset;
  tone: ToneKey;
  profileText: string;
  weekday: string;
  history: BrainTurn[];
  question: string;
  emit?: (event: BrainEvent) => void;
  abortSignal?: AbortSignal;
}): Promise<BrainAnswer> {
  const { ds } = input;
  const sources = new SourceRegistry();
  const actions: ProposedInstruction[] = [];
  const toolCalls: string[] = [];
  const toolOutputs: unknown[] = [];
  const started = performance.now();

  const messages: ModelMessage[] = [
    ...input.history
      .slice(-10)
      .map(
        (turn) => ({ role: turn.role, content: turn.content }) as ModelMessage,
      ),
    { role: 'user', content: input.question },
  ];

  try {
    const result = streamText({
      model: aiModel(),
      // Outils + consignes fixes : en cache (communs à tous) ; puis le contexte du jour.
      instructions: [
        { role: 'system', content: BRAIN_RULES, providerOptions: CACHED },
        {
          role: 'system',
          content: brainContext({
            locale: ds.locale,
            tone: input.tone,
            today: ds.today,
            weekday: input.weekday,
            timeZone: ds.timeZone,
            modules: ds.modules,
            profileText: input.profileText,
          }),
        },
      ],
      messages,
      tools: buildBrainTools(ds, sources, (action) => actions.push(action)),
      stopWhen: isStepCount(MAX_STEPS),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 1500,
      maxRetries: 1,
      timeout: 60_000,
      abortSignal: input.abortSignal,
    });

    let text = '';
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        text += part.text;
        input.emit?.({ type: 'text', text: part.text });
      } else if (part.type === 'tool-call') {
        toolCalls.push(part.toolName);
        input.emit?.({ type: 'status', tool: part.toolName });
      } else if (part.type === 'tool-result') {
        toolOutputs.push(part.output);
      } else if (part.type === 'error') {
        throw part.error;
      } else if (part.type === 'start-step' && text.length > 0) {
        // Texte écrit avant d'autres appels d'outils : seule la réponse finale compte.
        text = '';
        input.emit?.({ type: 'reset' });
      }
    }
    const usage = summarizeUsage(
      (await result.response).modelId || env().AI_MODEL,
      await result.totalUsage,
      performance.now() - started,
    );
    const finalText = text.trim();
    if (!finalText && actions.length === 0)
      throw new AiError('invalid_response', 'Réponse vide.');
    const shown = pickSources(sources.all(), finalText);
    return {
      text: stripRefs(finalText),
      sources: shown,
      actions,
      usage,
      toolCalls,
      toolOutputs,
      unknownNumbers: unknownNumbers(
        finalText,
        toolOutputs,
        input.question,
        shown.length,
      ),
    };
  } catch (error) {
    throw classifyAiError(error);
  }
}
