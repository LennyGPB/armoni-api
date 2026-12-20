import { z } from 'zod';

import type { Prisma } from '../generated/prisma/client.js';
import { recordAiCall } from '../ai/calls.js';
import { getUserContext } from '../ai/context.js';
import { loadBrainDataset } from '../brain/dataset.server.js';
import { getUserClock, type UserClock } from '../daily/clock.js';
import {
  dayBounds,
  dayToDbDate,
  dbDateToDay,
  localTime,
  shiftDay,
  type LocalDay,
} from '../daily/day.js';
import { singleFlight } from '../daily/once.js';
import { foodOwner } from '../modules/food/household.js';
import { prisma } from '../prisma/client.js';
import {
  availableMetrics,
  baseline,
  clampTarget,
  isQuestMetric,
  METRICS,
  questReward,
  questState,
  QUEST_METRICS,
  targetRange,
  type QuestMetric,
} from '../progress/quests.js';
import { MAX_INTENTIONS, syncProgress } from '../progress/service.js';

import {
  writeReview,
  type IntentionDraft,
  type IntentionOption,
} from './ai.js';
import {
  computeReviewFacts,
  reviewFactsSchema,
  reviewWeekStart,
  type ReviewFacts,
  type ReviewProgress,
} from './facts.js';

export type ReviewStatusKey = 'PENDING' | 'DONE' | 'SKIPPED';

export type IntentionChoice = {
  metric: QuestMetric;
  target: number;
  title: string;
  origin: 'AI' | 'USER';
};

export type ReviewChoices = {
  tasks: Record<string, 'keep' | 'reschedule' | 'drop'>;
  habits: Record<string, 'adjusted' | 'kept'>;
  intentions: IntentionChoice[];
};

const choicesSchema = z
  .object({
    tasks: z
      .record(z.string(), z.enum(['keep', 'reschedule', 'drop']))
      .catch({}),
    habits: z.record(z.string(), z.enum(['adjusted', 'kept'])).catch({}),
    intentions: z
      .array(
        z.object({
          metric: z.enum(QUEST_METRICS),
          target: z.number(),
          title: z.string(),
          origin: z.enum(['AI', 'USER']),
        }),
      )
      .catch([]),
  })
  .catch({ tasks: {}, habits: {}, intentions: [] });

const proposalsSchema = z
  .array(
    z.object({
      metric: z.enum(QUEST_METRICS),
      target: z.number(),
      title: z.string(),
    }),
  )
  .catch([]);

export type ReviewView = {
  id: string;
  weekStart: LocalDay;
  status: ReviewStatusKey;
  facts: ReviewFacts;
  /** Vide : l'interface montre le résumé calculé par l'app. */
  summary: string;
  proposals: IntentionDraft[];
  /** Mesures possibles pour une intention écrite par l'utilisateur (objectif réaliste). */
  options: IntentionOption[];
  choices: ReviewChoices;
  completedAt: Date | null;
};

const toJson = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

/** Semaine à passer en revue maintenant (dimanche soir → lundi soir), sinon `null`. */
export function availableWeek(
  clock: UserClock,
  now = new Date(),
): LocalDay | null {
  return reviewWeekStart(
    clock.today,
    localTime(now, clock.timeZone),
    clock.checkinTime,
  );
}

/** Pour l'accueil : la revue est-elle à faire ? (sans appel IA). */
export async function pendingReviewWeek(
  userId: string,
): Promise<LocalDay | null> {
  const clock = await getUserClock(userId);
  const week = availableWeek(clock);
  if (!week) return null;
  const row = await prisma.weeklyReview.findUnique({
    where: { userId_weekStart: { userId, weekStart: dayToDbDate(week) } },
    select: { status: true },
  });
  return !row || row.status === 'PENDING' ? week : null;
}

// ─── Calcul des faits ───────────────────────────────────────

const postponedSchema = z.object({ postponed: z.array(z.string()) });

async function buildFacts(userId: string, clock: UserClock, week: LocalDay) {
  const sync = await syncProgress(userId);
  const weekEnd = shiftDay(week, 6);
  const nextStart = shiftDay(week, 7);
  const mealsOwner = await foodOwner(userId);
  const [ds, checkins, quests, xp, badges, mealPlan, envelope] =
    await Promise.all([
      loadBrainDataset(clock),
      prisma.checkin.findMany({
        where: {
          userId,
          date: { gte: dayToDbDate(shiftDay(clock.today, -60)) },
        },
        select: { answers: true },
      }),
      prisma.quest.findMany({
        where: { userId, weekStart: dayToDbDate(week) },
      }),
      prisma.xpEvent.aggregate({
        where: {
          userId,
          revokedAt: null,
          day: { gte: dayToDbDate(week), lte: dayToDbDate(weekEnd) },
        },
        _sum: { amount: true },
      }),
      prisma.userBadge.findMany({
        where: {
          userId,
          unlockedAt: {
            gte: dayBounds(week, clock.timeZone).start,
            lt: dayBounds(weekEnd, clock.timeZone).end,
          },
        },
        select: { key: true },
      }),
      prisma.mealPlan.findFirst({
        where: {
          userId: mealsOwner,
          active: true,
          weekStart: dayToDbDate(nextStart),
        },
        select: { id: true },
      }),
      prisma.budgetEnvelope.findFirst({
        where: { userId, category: null, period: 'WEEK' },
        select: { amountMinor: true },
      }),
    ]);

  // Reports : chaque check-in liste les tâches repoussées au lendemain.
  const postponed = new Map<string, number>();
  for (const checkin of checkins) {
    const parsed = postponedSchema.safeParse(checkin.answers);
    if (parsed.success)
      for (const id of parsed.data.postponed)
        postponed.set(id, (postponed.get(id) ?? 0) + 1);
  }

  const states = quests.flatMap((quest) =>
    isQuestMetric(quest.metric)
      ? [
          {
            quest,
            state: questState(
              { metric: quest.metric, target: quest.target, scope: {} },
              week,
              // Fin de semaine : une quête non atteinte est ratée, même le dimanche soir.
              shiftDay(weekEnd, 1),
              sync.weekData,
            ),
          },
        ]
      : [],
  );
  const progress: ReviewProgress = {
    xpWeek: xp._sum.amount ?? 0,
    level: sync.level,
    streakDays: sync.streak.current,
    questsDone: states
      .filter((s) => s.state.done)
      .map((s) => ({ title: s.quest.title || s.quest.metric, xp: s.quest.xp })),
    questsFailed: states
      .filter((s) => !s.state.done)
      .map((s) => ({ title: s.quest.title || s.quest.metric })),
    badges: badges.map((b) => b.key),
  };

  const facts = computeReviewFacts({
    ds,
    weekStart: week,
    postponed,
    progress,
    nextWeek: {
      mealPlanReady: mealPlan !== null,
      envelope: envelope?.amountMinor ?? null,
    },
  });
  const options: IntentionOption[] = availableMetrics(sync.modules).map(
    (metric) => {
      const usual = baseline(metric, nextStart, sync.weekData);
      const range = targetRange(metric, usual);
      return { metric, min: range.min, max: range.max, usualPerWeek: usual };
    },
  );
  return { facts, options };
}

// ─── Création (une revue par semaine) ───────────────────────

const reviewFlight = singleFlight<ReviewView>();

function toView(
  row: {
    id: string;
    weekStart: Date;
    status: ReviewStatusKey;
    facts: unknown;
    summary: string;
    proposals: unknown;
    choices: unknown;
    completedAt: Date | null;
  },
  options: IntentionOption[],
): ReviewView | null {
  const facts = reviewFactsSchema.safeParse(row.facts);
  if (!facts.success) return null;
  return {
    id: row.id,
    weekStart: dbDateToDay(row.weekStart),
    status: row.status,
    facts: facts.data,
    summary: row.summary,
    proposals: proposalsSchema.parse(row.proposals),
    options,
    choices: choicesSchema.parse(row.choices),
    completedAt: row.completedAt,
  };
}

/**
 * La revue de la semaine disponible : créée au premier passage (faits + texte IA vérifié).
 * Un résumé IA avec un nombre inventé est écarté (l'app montre le sien).
 */
export async function ensureReview(userId: string): Promise<ReviewView | null> {
  const clock = await getUserClock(userId);
  const week = availableWeek(clock);
  if (!week) return null;
  return reviewFlight(`${userId}:${week}`, async () => {
    const existing = await prisma.weeklyReview.findUnique({
      where: { userId_weekStart: { userId, weekStart: dayToDbDate(week) } },
    });
    const { facts, options } = await buildFacts(userId, clock, week);
    if (existing) {
      const view = toView(existing, options);
      // Faits illisibles (format changé) : on les recalcule.
      if (view)
        return view.status === 'PENDING'
          ? { ...view, facts: mergeLive(view.facts, facts) }
          : view;
    }

    const context = await getUserContext(userId, { timeZone: clock.timeZone });
    const writing = await writeReview({
      facts,
      options,
      tone: context.tone,
      profileText: context.profileText,
    });
    const aiCallId = writing.ok
      ? await recordAiCall({
          userId,
          kind: 'WEEKLY_REVIEW',
          usage: writing.usage,
        })
      : await recordAiCall({
          userId,
          kind: 'WEEKLY_REVIEW',
          error: writing.error,
        });
    if (writing.ok && writing.issues.length > 0)
      console.warn('[review] nombres absents des faits', writing.issues.length);
    const summary =
      writing.ok && writing.issues.length === 0 ? writing.summary : '';
    const proposals = writing.ok ? writing.intentions : [];

    const row = await prisma.weeklyReview.upsert({
      where: { userId_weekStart: { userId, weekStart: dayToDbDate(week) } },
      create: {
        userId,
        weekStart: dayToDbDate(week),
        facts: toJson(facts),
        summary,
        proposals: toJson(proposals),
        aiCallId,
      },
      update: {
        facts: toJson(facts),
        summary,
        proposals: toJson(proposals),
        aiCallId,
      },
    });
    return toView(row, options)!;
  });
}

/**
 * Pendant la revue, « ce qui traîne » et la semaine suivante suivent les données (une tâche
 * replanifiée disparaît) ; le reste reste tel qu'il a été résumé.
 */
function mergeLive(stored: ReviewFacts, live: ReviewFacts): ReviewFacts {
  return { ...stored, lingering: live.lingering, nextWeek: live.nextWeek };
}

// ─── Fin, passer, historique ────────────────────────────────

const completeSchema = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tasks: z.record(z.string().max(64), z.enum(['keep', 'reschedule', 'drop'])),
  habits: z.record(z.string().max(64), z.enum(['adjusted', 'kept'])),
  intentions: z
    .array(
      z.object({
        metric: z.enum(QUEST_METRICS),
        target: z.number().int().min(1).max(50),
        title: z.string().trim().min(1).max(60),
        origin: z.enum(['AI', 'USER']),
      }),
    )
    .max(MAX_INTENTIONS),
});

/**
 * Termine la revue : les intentions deviennent des quêtes de la semaine suivante (objectif
 * ramené dans la fourchette réaliste, récompense calculée par l'app). Idempotent.
 */
export async function completeReview(
  userId: string,
  input: unknown,
): Promise<boolean> {
  const parsed = completeSchema.safeParse(input);
  if (!parsed.success) return false;
  const { weekStart: week, intentions, tasks, habits } = parsed.data;
  const row = await prisma.weeklyReview.findUnique({
    where: { userId_weekStart: { userId, weekStart: dayToDbDate(week) } },
    select: { id: true, status: true },
  });
  if (!row) return false;
  if (row.status === 'DONE') return true;

  const sync = await syncProgress(userId);
  const nextStart = shiftDay(week, 7);
  const allowed = new Set(availableMetrics(sync.modules));
  const quests = intentions
    .filter((intention) => allowed.has(intention.metric))
    .map((intention) => {
      const target = clampTarget(
        intention.metric,
        baseline(intention.metric, nextStart, sync.weekData),
        METRICS[intention.metric].max === 1 ? 1 : intention.target,
      );
      return {
        userId,
        weekStart: dayToDbDate(nextStart),
        metric: intention.metric,
        target,
        xp: questReward(intention.metric, target),
        title: intention.title.replace(/\s+/g, ' '),
        scope: {},
        origin: 'INTENTION',
      };
    });

  const choices: ReviewChoices = { tasks, habits, intentions };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.weeklyReview.updateMany({
      where: { id: row.id, status: { not: 'DONE' } },
      data: {
        status: 'DONE',
        completedAt: new Date(),
        choices: toJson(choices),
      },
    });
    if (updated.count === 1 && quests.length > 0)
      await tx.quest.createMany({ data: quests });
  });
  return true;
}

/** Passer la revue : elle reste dans l'historique (avec ses chiffres, sans texte IA). */
export async function skipReview(
  userId: string,
  week: LocalDay,
): Promise<boolean> {
  const clock = await getUserClock(userId);
  if (availableWeek(clock) !== week) return false;
  const existing = await prisma.weeklyReview.findUnique({
    where: { userId_weekStart: { userId, weekStart: dayToDbDate(week) } },
    select: { status: true },
  });
  if (existing) {
    const { count } = await prisma.weeklyReview.updateMany({
      where: { userId, weekStart: dayToDbDate(week), status: 'PENDING' },
      data: { status: 'SKIPPED' },
    });
    return count === 1;
  }
  const { facts } = await buildFacts(userId, clock, week);
  await prisma.weeklyReview.create({
    data: {
      userId,
      weekStart: dayToDbDate(week),
      status: 'SKIPPED',
      facts: toJson(facts),
      summary: '',
    },
  });
  return true;
}

export async function listReviews(userId: string) {
  const rows = await prisma.weeklyReview.findMany({
    where: { userId },
    orderBy: { weekStart: 'desc' },
    take: 60,
    select: {
      weekStart: true,
      status: true,
      summary: true,
      completedAt: true,
      facts: true,
    },
  });
  return rows.map((row) => {
    const facts = reviewFactsSchema.safeParse(row.facts);
    return {
      weekStart: dbDateToDay(row.weekStart),
      status: row.status as ReviewStatusKey,
      summary: row.summary,
      completedAt: row.completedAt,
      facts: facts.success ? facts.data : null,
    };
  });
}

export async function getReview(
  userId: string,
  week: LocalDay,
): Promise<ReviewView | null> {
  const row = await prisma.weeklyReview.findUnique({
    where: { userId_weekStart: { userId, weekStart: dayToDbDate(week) } },
  });
  return row ? toView(row, []) : null;
}

/** Intentions de la semaine en cours (brief du lundi). */
export async function weekIntentions(
  userId: string,
  monday: LocalDay,
): Promise<string[]> {
  const rows = await prisma.quest.findMany({
    where: { userId, weekStart: dayToDbDate(monday), origin: 'INTENTION' },
    orderBy: { createdAt: 'asc' },
    take: MAX_INTENTIONS,
    select: { title: true },
  });
  return rows.map((row) => row.title).filter(Boolean);
}
