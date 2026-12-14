import { Injectable, Logger } from '@nestjs/common';
import { generateText, Output } from 'ai';
import { z } from 'zod';

import {
  aiModel,
  classifyAiError,
  limitHighlights,
  summarizeUsage,
  type AiError,
  type AiUsage,
} from '../ai/ai.js';
import { EN_LABELS } from '../ai/labels-en.js';
import { formatUserContext } from '../ai/user-context.js';
import { env } from '../config/env.js';
import { readRoutinesSettings } from '../modules/registry.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { readRhythm, type ToneKey } from '../profile/options.js';

/**
 * Portrait de départ (miroir de fluid-web/src/lib/ai/profile/generate.ts) :
 * sortie structurée validée par Zod, enregistrée avec son coût (AiCall PROFILE).
 */

const TIMEOUT_MS = 45_000;

/** Pas de min/max dans le schéma envoyé au modèle : appliqués après. */
const outputSchema = z.object({
  aiSummary: z
    .string()
    .describe(
      "3 to 4 sentences, second person, in the user's language and chosen tone.",
    ),
  startTitle: z
    .string()
    .describe('Starting title, 1 to 3 words, tied to the aspirations.'),
  suggestedHabits: z
    .array(z.string())
    .describe(
      'Exactly 3 short daily habits when asked for, otherwise an empty array.',
    ),
});

export type Portrait = {
  aiSummary: string;
  startTitle: string;
  suggestedHabits: string[];
};

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;

const DAILY_TIME_LIMIT: Record<string, string> = {
  lt30: 'each habit takes 10 minutes or less, all three fit in under 30 minutes a day',
  '30to60': 'each habit takes 20 minutes or less',
  gt60: 'habits can take up to 30 minutes each',
};

function instructions(input: {
  locale: 'fr' | 'en';
  tone: ToneKey;
  withHabits: boolean;
  dailyTime: string | null;
}): string {
  const tone = EN_LABELS.tone[input.tone];
  const habits = input.withHabits
    ? `- suggestedHabits: exactly 3 concrete daily habits that move the user toward their aspirations. Each one is 2 to 6 words, starts with a verb, and is realistic for their available time (${
        DAILY_TIME_LIMIT[input.dailyTime ?? ''] ??
        'each habit takes 15 minutes or less'
      }). Vary them (body, mind, organisation…) when it fits.`
    : '- suggestedHabits: an empty array.';

  return `You write the opening portrait of a new user of Armoni, a "second brain" app: the user talks, Armoni sorts, plans and follows up.

Write in ${LANGUAGE[input.locale]}, in this tone: ${tone.name} (${tone.description}).

Return:
- aiSummary: 3 to 4 sentences, second person. Factual: use only what the profile says, linking who they are, who they want to become and how Armoni will help with their active modules. No flattery, no superlatives, no promises, no emojis, no quotes from the profile.
  Wrap the 3 to 5 most meaningful phrases (2 to 5 words each: their goals, key traits, what Armoni will do) in **double asterisks**, for example "tu veux devenir **plus organisé**". Never wrap a whole sentence; use no other formatting.
- startTitle: a starting title of 1 to 3 words tied to their aspirations, like a first rank they will grow from (e.g. "Éveillé", "Apprenti stratège", "Steady Starter"). Capitalized, no punctuation, no emoji.
${habits}`;
}

function clean(value: string, max: number): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.length > max
    ? `${trimmed.slice(0, max - 1).trimEnd()}…`
    : trimmed;
}

@Injectable()
export class PortraitService {
  private readonly logger = new Logger(PortraitService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Appels « portrait » des dernières 24 h (plafond de coût par utilisateur). */
  async recentCalls(userId: string): Promise<number> {
    return this.prisma.aiCall.count({
      where: {
        userId,
        kind: 'PROFILE',
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    });
  }

  async generate(userId: string): Promise<Portrait> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        locale: true,
        profile: true,
        modules: { select: { key: true, enabled: true, settings: true } },
      },
    });
    const tone: ToneKey = user.profile?.tone ?? 'BUDDY';
    const { profileText, enabledModules } = formatUserContext({
      // On régénère : l'ancien portrait ne doit pas servir de modèle.
      aiSummary: null,
      identityTags: user.profile?.identityTags ?? [],
      identity: user.profile?.identity ?? null,
      aspirations: user.profile?.aspirations ?? [],
      interests: user.profile?.interests ?? [],
      rhythm: user.profile?.rhythm,
      tone,
      modules: user.modules,
    });
    const withHabits = enabledModules.includes('ROUTINES');
    const started = performance.now();

    try {
      const result = await generateText({
        model: aiModel(),
        instructions: instructions({
          locale: user.locale === 'en' ? 'en' : 'fr',
          tone,
          withHabits,
          dailyTime: readRhythm(user.profile?.rhythm).dailyTime,
        }),
        prompt: `User profile:\n${profileText}`,
        output: Output.object({ schema: outputSchema }),
        providerOptions: { anthropic: { effort: 'low' } },
        maxOutputTokens: 3000,
        maxRetries: 1,
        timeout: TIMEOUT_MS,
      });

      const usage = summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      );
      const output = result.output;
      const aiSummary = limitHighlights(clean(output.aiSummary, 950), 5);
      const startTitle = clean(output.startTitle.replace(/[.!?«»"]/g, ''), 40);
      const suggestedHabits = withHabits
        ? output.suggestedHabits
            .map((habit) => clean(habit, 80))
            .filter(Boolean)
            .slice(0, 3)
        : [];
      if (!aiSummary || !startTitle) throw new Error('Portrait vide.');

      await this.prisma.$transaction(async (tx) => {
        await tx.userProfile.upsert({
          where: { userId },
          create: { userId, aiSummary, startTitle },
          update: { aiSummary, startTitle },
        });
        if (withHabits) {
          const routines = await tx.userModule.findUnique({
            where: { userId_key: { userId, key: 'ROUTINES' } },
            select: { settings: true },
          });
          const settings = readRoutinesSettings(routines?.settings);
          await tx.userModule.update({
            where: { userId_key: { userId, key: 'ROUTINES' } },
            data: { settings: { ...settings, suggestedHabits } },
          });
        }
      });
      await this.record(userId, { usage });
      return { aiSummary, startTitle, suggestedHabits };
    } catch (error) {
      const aiError = classifyAiError(error);
      // Jamais le contenu du profil dans les logs : seulement le code.
      this.logger.error(`Portrait impossible (${aiError.code})`);
      await this.record(userId, { error: aiError });
      throw aiError;
    }
  }

  private async record(
    userId: string,
    input: { usage?: AiUsage; error?: AiError },
  ): Promise<void> {
    const { usage, error } = input;
    await this.prisma.aiCall.create({
      data: {
        userId,
        kind: 'PROFILE',
        model: usage?.model ?? env().AI_MODEL,
        inputTokens: usage?.inputTokens,
        outputTokens: usage?.outputTokens,
        cacheReadTokens: usage?.cacheReadTokens,
        cacheWriteTokens: usage?.cacheWriteTokens,
        costUsd: usage?.costUsd,
        latencyMs: usage?.latencyMs,
        error: error ? `${error.code}: ${error.message}`.slice(0, 1000) : null,
      },
    });
  }
}
