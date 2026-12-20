import { generateText } from 'ai';

import type { Locale } from '../common/locale.js';
import { MODULE_KEYS, type ModuleKey } from '../modules/keys.js';

import {
  aiModel,
  AiError,
  classifyAiError,
  summarizeUsage,
  type AiUsage,
} from '../ai/ai.js';
import { formatIcu } from '../common/icu.js';
import { env } from '../config/env.js';
import { SUMMARY_MESSAGES } from './summary-messages.js';
import type { SummaryKey, SummaryTranslate } from './summary.js';
import { normalizeToolCalls, type RawToolCall } from './parse.js';
import { summarizeAction } from './summary.js';
import {
  buildDumpContext,
  buildUserBlock,
  DUMP_SYSTEM_PROMPT,
} from './prompt.js';
import { allowedTools, type ProposedAction } from './schemas.js';
import {
  LINK_GUIDE,
  PHOTO_GUIDE,
  sourceMessage,
  type DumpSource,
} from './source.js';
import {
  buildDumpTools,
  SUGGEST_MODULE_TOOL,
  SUGGEST_MODULE_TOOL_NAME,
  suggestModuleInputSchema,
} from './tools.js';

/**
 * Pipeline complet d'un dump texte : appel du modèle → normalisation → coût.
 * Ne touche pas la base (c'est le rôle de DumpService) : utilisable tel quel par l'eval.
 */

export const DUMP_TIMEOUT_MS = 30_000;

/** Ce que le dump sait de l'utilisateur (voir `getUserContext`). */
export type DumpUserContext = {
  /** Bloc compact décrivant le profil, en anglais (stable d'un appel à l'autre). */
  profileText: string;
  enabledModules: readonly ModuleKey[];
  defaultCurrency: string;
};

/** Une partie du message relève d'un module désactivé : on propose de l'activer. */
export type ModuleSuggestion = { module: ModuleKey; excerpt: string };

export type DumpRunResult = {
  actions: ProposedAction[];
  dropped: number;
  moduleSuggestions: ModuleSuggestion[];
  usage: AiUsage;
  raw: {
    text: string;
    finishReason: string;
    toolCalls: RawToolCall[];
  };
};

const cached = { anthropic: { cacheControl: { type: 'ephemeral' } } } as const;

/** Recalcule les résumés (ex. actions ajoutées ou complétées par un module après l'analyse). */
/**
 * Le découpage d'un dump est une extraction courte : pas de réflexion préalable (`between_tools`,
 * Sonnet 5.5 uniquement) et effort bas → latence et coût minimaux.
 */
function dumpProviderOptions() {
  const anthropic = env().AI_MODEL.startsWith('claude-sonnet-5-5')
    ? { thinking: { type: 'between_tools' }, effort: 'low' }
    : { effort: 'low' };
  return { anthropic };
}

export function summaryTranslator(locale: Locale): SummaryTranslate {
  const messages: Record<SummaryKey, string> = SUMMARY_MESSAGES[locale];
  return (key, values) => formatIcu(messages[key], values, locale);
}

/** Recalcule les résumés (ex. actions ajoutées ou complétées par un module après l'analyse). */
export function summarizeActions(
  actions: ProposedAction[],
  locale: Locale,
): ProposedAction[] {
  const t = summaryTranslator(locale);
  return actions.map((action) => ({
    ...action,
    summary: summarizeAction(action, t, locale),
  }));
}

export async function runDump({
  text,
  photo,
  link,
  locale,
  timeZone,
  context,
  now = new Date(),
}: DumpSource & {
  locale: Locale;
  timeZone: string;
  context: DumpUserContext;
  now?: Date;
}): Promise<DumpRunResult> {
  const started = performance.now();
  const t = summaryTranslator(locale);
  const message = sourceMessage({ text, link });
  const allowed = allowedTools(context.enabledModules);
  const offModules = MODULE_KEYS.filter(
    (key) => !context.enabledModules.includes(key),
  );

  try {
    const result = await generateText({
      model: aiModel(),
      // Ordre envoyé : outils → consignes → profil → date. Deux points de cache :
      // 1. outils + consignes : partagé par tous les utilisateurs ayant les mêmes modules ;
      // 2. profil : réutilisé si l'utilisateur refait un dump dans les 5 minutes.
      instructions: [
        {
          role: 'system',
          content: DUMP_SYSTEM_PROMPT,
          providerOptions: cached,
        },
        {
          role: 'system',
          content: buildUserBlock(context.profileText),
          providerOptions: cached,
        },
        {
          role: 'system',
          content: buildDumpContext({ now, timeZone, locale }),
        },
        // Après les points de cache : un dump texte n'en paie rien.
        ...[photo && PHOTO_GUIDE, link && LINK_GUIDE]
          .filter((guide) => guide !== undefined)
          .map((content) => ({ role: 'system' as const, content })),
      ],
      messages: [
        {
          role: 'user',
          content: photo
            ? [
                {
                  type: 'file',
                  mediaType: 'image/jpeg',
                  data: { type: 'data', data: photo },
                },
                { type: 'text', text: message || 'Sort this photo.' },
              ]
            : message,
        },
      ],
      tools: {
        ...buildDumpTools(allowed),
        ...(offModules.length > 0
          ? { [SUGGEST_MODULE_TOOL_NAME]: SUGGEST_MODULE_TOOL }
          : {}),
      },
      toolChoice: 'auto',
      providerOptions: dumpProviderOptions(),
      maxOutputTokens: 4000,
      maxRetries: 1,
      timeout: DUMP_TIMEOUT_MS,
    });

    if (result.finishReason === 'content-filter') {
      throw new AiError('refused', 'Le modèle a refusé la demande.');
    }

    const toolCalls: RawToolCall[] = result.toolCalls.map((call) => ({
      toolName: call.toolName,
      input: call.input,
    }));

    if (result.finishReason === 'length' && toolCalls.length === 0) {
      throw new AiError('invalid_response', 'Réponse tronquée sans action.');
    }

    const moduleSuggestions = parseModuleSuggestions(toolCalls, offModules);
    const { actions, dropped } = normalizeToolCalls(
      toolCalls.filter(
        (call) =>
          call.toolName !== SUGGEST_MODULE_TOOL_NAME &&
          // Une photo ou une page ne dit rien de durable sur la personne.
          !((photo || link) && call.toolName === 'suggestProfileUpdate'),
      ),
      {
        now,
        timeZone,
        locale,
        t,
        allowedTools: allowed,
        defaultCurrency: context.defaultCurrency,
      },
    );

    return {
      actions,
      dropped,
      moduleSuggestions,
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
      raw: { text: result.text, finishReason: result.finishReason, toolCalls },
    };
  } catch (error) {
    throw classifyAiError(error);
  }
}

/** Suggestions valides, pour des modules réellement éteints, une seule par module. */
function parseModuleSuggestions(
  toolCalls: RawToolCall[],
  offModules: readonly ModuleKey[],
): ModuleSuggestion[] {
  const byModule = new Map<ModuleKey, ModuleSuggestion>();
  for (const call of toolCalls) {
    if (call.toolName !== SUGGEST_MODULE_TOOL_NAME) continue;
    const parsed = suggestModuleInputSchema.safeParse(call.input);
    if (!parsed.success || !offModules.includes(parsed.data.module)) continue;
    if (byModule.has(parsed.data.module)) continue;
    byModule.set(parsed.data.module, {
      module: parsed.data.module,
      excerpt: parsed.data.excerpt.trim().slice(0, 80),
    });
  }
  return [...byModule.values()];
}
