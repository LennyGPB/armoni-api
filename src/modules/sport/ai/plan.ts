import { generateText, Output } from 'ai';
import { z } from 'zod';

import { recordAiCall } from '../../../ai/calls.js';
import { aiModel } from '../../../ai/ai.js';
import { env } from '../../../config/env.js';
import { getUserContext } from '../../../ai/context.js';
import { classifyAiError, type AiError } from '../../../ai/ai.js';
import { summarizeUsage } from '../../../ai/ai.js';
import { prisma } from '../../../prisma/client.js';

import { getActivePlan, getSportSettings } from '../service.js';
import { exerciseKey, planSessionsSchema, type PlanSession } from '../types.js';

const LANGUAGE = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
} as const;
const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/** Sortie demandée à l'IA (souple, puis normalisée et validée par `planSessionsSchema`). */
const outputSchema = z.object({
  sessions: z.array(
    z.object({
      day: z.number().describe('1 = Monday … 7 = Sunday.'),
      title: z
        .string()
        .describe(
          'Short title: "Haut du corps", "Course facile", "Full body".',
        ),
      focus: z
        .string()
        .describe('Targeted areas, comma separated: "pecs, dos, épaules".'),
      durationMin: z.number(),
      moment: z.enum(['MORNING', 'AFTERNOON', 'EVENING']).nullable(),
      exercises: z.array(
        z.object({
          name: z.string(),
          description: z.string().describe('How to do it, one short sentence.'),
          kind: z.enum(['strength', 'cardio', 'mobility']),
          sets: z.number(),
          reps: z
            .number()
            .nullable()
            .describe('Reps per set, or null for timed work.'),
          durationSec: z
            .number()
            .nullable()
            .describe('Seconds per set for timed work, else null.'),
          weightKg: z
            .number()
            .nullable()
            .describe('Suggested load in kg, null for bodyweight.'),
          restSec: z.number(),
        }),
      ),
    }),
  ),
  note: z
    .string()
    .nullable()
    .describe(
      'Short message to the user if needed (e.g. caution about a reported pain). Else null.',
    ),
});

function clampInt(
  value: number | null,
  min: number,
  max: number,
): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, Math.round(value)));
}

const describe = (sessions: PlanSession[]) =>
  sessions
    .map(
      (s) =>
        `${DAY_NAMES[s.day - 1]}: ${s.title} (${s.exercises.map((e) => e.name).join(', ')})`,
    )
    .join('; ');

/**
 * Programme hebdomadaire réaliste selon l'objectif, le niveau, le matériel, le temps et les
 * jours préférés. `instruction` : demande en langage naturel (« moins de jambes »).
 * Pas de conseil médical : une douleur signalée → séances allégées ou pause, et conseil de
 * consulter si elle persiste, sans diagnostic. Le nouveau programme remplace l'ancien.
 */
export async function generatePlan(
  userId: string,
  instruction: string | null,
): Promise<{ ok: true } | { ok: false; error: AiError | 'invalid' }> {
  const [context, settings, previous] = await Promise.all([
    getUserContext(userId),
    getSportSettings(userId),
    getActivePlan(userId),
  ]);
  // Les séances de l'utilisateur restent : l'IA complète la semaine autour.
  const own = previous?.sessions.filter((s) => s.custom) ?? [];
  const proposed = previous?.sessions.filter((s) => !s.custom) ?? [];
  const taken = own.map((s) => s.day);
  if (own.length >= 7) return { ok: false, error: 'invalid' };
  const sessionsPerWeek = Math.min(
    7 - own.length,
    Math.max(1, (settings.sessionsPerWeek ?? 3) - own.length),
  );
  const preferredDays = settings.preferredDays.filter(
    (d) => !taken.includes(d),
  );
  const days = preferredDays.length
    ? preferredDays.map((d) => DAY_NAMES[d - 1]).join(', ')
    : 'any, spread out with rest days';

  const prompt = `User profile:
${context.profileText}

Sport settings:
- goals: ${settings.goal.join(', ') || 'general fitness'}
- level: ${settings.level ?? 'beginner'}
- equipment: ${settings.equipment ?? 'none'}
- sessions to create: ${sessionsPerWeek}
- preferred days: ${days}
- max session duration: ${settings.maxMinutes ?? 60} min
- areas to be careful with (said by the user, not a diagnosis): ${settings.careAreas ?? 'none'}
${proposed.length ? `\nCurrent program (keep continuity unless asked otherwise): ${describe(proposed)}` : ''}
${own.length ? `\nSessions the user wrote (kept as is, never return them, their days are taken; balance the rest around them): ${describe(own)}` : ''}
${instruction ? `\nThe user asks: "${instruction}"` : ''}`;

  const started = performance.now();
  try {
    const result = await generateText({
      model: aiModel(),
      instructions: `You are the sport coach of FLUID, a "second brain" app. Build a realistic WEEKLY program.
- Exactly ${sessionsPerWeek} sessions, on different days${preferredDays.length >= sessionsPerWeek ? ', only on the preferred days' : ''}${own.length ? ', never on a taken day' : ''}, each within the max duration.
- 3 to 7 exercises per session, adapted to the equipment and level; progressive and safe. Rest 30–120 s.
- Use only the user's equipment. Bodyweight exercises have weightKg null.
- Names and descriptions in ${LANGUAGE[context.locale]}; descriptions are one short sentence on how to execute.
- Never give medical advice or a diagnosis. If the user mentions pain or an area to be careful with: avoid loading it, lighten the sessions or suggest a pause, and in "note" kindly suggest seeing a professional if it persists.
- If the user asks for a change, apply it and keep the rest coherent.`,
      prompt,
      output: Output.object({ schema: outputSchema }),
      providerOptions: { anthropic: { effort: 'low' } },
      maxOutputTokens: 4000,
      maxRetries: 1,
      timeout: 60_000,
    });
    const aiCallId = await recordAiCall({
      userId,
      kind: 'SPORT_PLAN',
      usage: summarizeUsage(
        result.response.modelId || env().AI_MODEL,
        result.totalUsage,
        performance.now() - started,
      ),
    });

    // Relues : une séance a pu être créée pendant la génération.
    const kept =
      (await getActivePlan(userId))?.sessions.filter((s) => s.custom) ?? [];
    const usedDays = new Set<number>(kept.map((s) => s.day));
    const sessions: PlanSession[] = [];
    for (const [index, raw] of result.output.sessions.entries()) {
      const day = clampInt(raw.day, 1, 7);
      if (!day || usedDays.has(day) || sessions.length >= sessionsPerWeek)
        continue;
      usedDays.add(day);
      sessions.push({
        id: `s${index + 1}${Date.now().toString(36).slice(-4)}`,
        day,
        title: raw.title.trim().slice(0, 60),
        focus: raw.focus.trim().slice(0, 80),
        durationMin:
          clampInt(raw.durationMin, 5, settings.maxMinutes ?? 240) ?? 30,
        moment: raw.moment,
        exercises: raw.exercises.slice(0, 10).map((e) => ({
          key: exerciseKey(e.name) || 'exercice',
          name: e.name.trim().slice(0, 80),
          description: e.description.trim().slice(0, 200),
          kind: e.kind,
          sets: clampInt(e.sets, 1, 8) ?? 3,
          reps: clampInt(e.reps, 1, 50),
          durationSec:
            e.reps === null ? (clampInt(e.durationSec, 5, 7200) ?? 30) : null,
          weightKg:
            e.weightKg !== null && Number.isFinite(e.weightKg) && e.weightKg > 0
              ? Math.min(400, Math.round(e.weightKg * 2) / 2)
              : null,
          restSec: clampInt(e.restSec, 0, 300) ?? 60,
        })),
      });
    }
    const parsed = planSessionsSchema.safeParse(
      [...kept, ...sessions].sort((a, b) => a.day - b.day),
    );
    if (!parsed.success || sessions.length === 0)
      return { ok: false, error: 'invalid' };

    await prisma.$transaction([
      prisma.workoutPlan.updateMany({
        where: { userId, active: true },
        data: { active: false },
      }),
      prisma.workoutPlan.create({
        data: {
          userId,
          sessions: parsed.data,
          note: result.output.note?.trim().slice(0, 500) || null,
          instruction: instruction?.slice(0, 300) ?? null,
          aiCallId,
        },
      }),
    ]);
    return { ok: true };
  } catch (error) {
    const aiError = classifyAiError(error);
    await recordAiCall({ userId, kind: 'SPORT_PLAN', error: aiError });
    return { ok: false, error: aiError };
  }
}
