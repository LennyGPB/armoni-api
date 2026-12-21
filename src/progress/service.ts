import { inFlight } from '../common/in-flight.js';
import { z } from 'zod';

import type { XpSource } from '../generated/prisma/enums.js';
import { getUserClock, type UserClock } from '../daily/clock.js';
import {
  dayToDbDate,
  dbDateToDay,
  shiftDay,
  type LocalDay,
} from '../daily/day.js';
import { singleFlight } from '../daily/once.js';
import { prisma } from '../prisma/client.js';
import { isModuleKey, type ModuleKey } from '../modules/keys.js';
import { weekStart } from '../modules/routines/streak.js';

import { generateQuestDrafts, generateTitles, type QuestOption } from './ai.js';
import { badgeProgress, MEDITATION_WORDS, type BadgeKey } from './badges.js';
import { collectXpFacts, type ExpenseDay } from './facts.server.js';
import { activeDays, planLedger, type XpFact } from './ledger.js';
import {
  levelFromXp,
  levelInfo,
  nextTier,
  tierFor,
  TITLE_TIERS,
} from './level.js';
import {
  availableMetrics,
  baseline,
  clampTarget,
  isQuestMetric,
  METRICS,
  questReward,
  questState,
  targetRange,
  type QuestMetric,
  type QuestState,
  type WeekData,
} from './quests.js';
import { XP_RULES, type XpSourceKey } from './rules.js';
import { globalStreak, type GlobalStreak } from './streak.js';
import { isAccentKey, type AccentKey } from './themes.js';
import { openModules } from '../premium/access.js';

/** Fenêtre des synchronisations courantes (le rattrapage complet n'a lieu qu'une fois). */
const WINDOW_DAYS = 35;

const titlesSchema = z
  .array(
    z.object({ level: z.number().int(), title: z.string().min(1).max(60) }),
  )
  .catch([]);
const scopeSchema = z
  .object({ category: z.string().nullable().optional() })
  .catch({});

export type TitleEntry = { level: number; title: string };

export type QuestView = {
  id: string;
  metric: QuestMetric;
  title: string;
  target: number;
  xp: number;
  category: string | null;
  /** AI : quête de la semaine ; INTENTION : choisie pendant la revue hebdo. */
  origin: 'AI' | 'INTENTION';
  state: QuestState;
};

type QuestRow = {
  id: string;
  weekStart: Date;
  metric: string;
  target: number;
  xp: number;
  title: string;
  scope: unknown;
  origin: string;
};

function toQuest(
  row: QuestRow,
  today: LocalDay,
  data: WeekData,
): QuestView | null {
  if (!isQuestMetric(row.metric)) return null;
  const scope = scopeSchema.parse(row.scope);
  return {
    id: row.id,
    metric: row.metric,
    title: row.title,
    target: row.target,
    xp: row.xp,
    category: scope.category ?? null,
    origin: row.origin === 'INTENTION' ? 'INTENTION' : 'AI',
    state: questState(
      { metric: row.metric, target: row.target, scope },
      dbDateToDay(row.weekStart),
      today,
      data,
    ),
  };
}

/** Par semaine : 3 quêtes IA et 2 intentions au plus (deux générations simultanées ne doublent rien). */
export const MAX_INTENTIONS = 2;
function firstThreePerWeek<T extends { weekStart: Date; origin: string }>(
  rows: T[],
): T[] {
  const counts = new Map<string, number>();
  return rows.filter((row) => {
    const intention = row.origin === 'INTENTION';
    const key = `${dbDateToDay(row.weekStart)}:${intention ? 'I' : 'A'}`;
    const count = counts.get(key) ?? 0;
    counts.set(key, count + 1);
    return count < (intention ? MAX_INTENTIONS : 3);
  });
}

const factActiveDays = (facts: XpFact[]) =>
  new Set(facts.filter((f) => XP_RULES[f.source].action).map((f) => f.day));

export type SyncResult = {
  clock: UserClock;
  modules: ModuleKey[];
  aspirations: string[];
  xp: number;
  level: number;
  seenLevel: number;
  accent: AccentKey;
  titles: TitleEntry[];
  titlesKey: string | null;
  titlesTriedAt: Date | null;
  streak: GlobalStreak;
  quests: QuestView[];
  weekData: WeekData;
  badges: {
    key: BadgeKey;
    value: number;
    target: number;
    earned: boolean;
    unlockedAt: Date | null;
  }[];
};

/**
 * Synchronise l'XP avec les données (une fois par requête) : nouveaux gains, annulations,
 * quêtes réussies, niveau (jamais en baisse) et badges. Le premier passage rattrape tout
 * l'historique (sans multiplicateur ni retour visuel).
 */
export const syncProgress = inFlight(
  async (userId: string): Promise<SyncResult> => {
    const clock = await getUserClock(userId);
    const { today, timeZone } = clock;

    const [profile, modulesRows, existingProgress] = await Promise.all([
      prisma.userProfile.findUnique({
        where: { userId },
        select: { aspirations: true },
      }),
      openModules(
        userId,
        prisma.userModule.findMany({
          where: { userId, enabled: true },
          select: { key: true },
        }),
      ),
      prisma.userProgress.findUnique({ where: { userId } }),
    ]);
    const aspirations = profile?.aspirations ?? [];
    const modules = modulesRows.map((m) => m.key).filter(isModuleKey);
    const progress =
      existingProgress ??
      (await prisma.userProgress.upsert({
        where: { userId },
        create: { userId, startDay: dayToDbDate(today) },
        update: {},
      }));
    const full = progress.backfilledAt === null;
    const from = full ? null : shiftDay(today, -WINDOW_DAYS);
    const startDay = dbDateToDay(progress.startDay);

    const [collected, questRows, existing] = await Promise.all([
      collectXpFacts({ userId, timeZone, today, from, aspirations }),
      prisma.quest.findMany({
        where: {
          userId,
          ...(from ? { weekStart: { gte: dayToDbDate(weekStart(from)) } } : {}),
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.xpEvent.findMany({
        where: { userId },
        select: {
          source: true,
          sourceKey: true,
          day: true,
          amount: true,
          revokedAt: true,
          label: true,
        },
      }),
    ]);

    // Quêtes réussies → un gain (récompense propre), mesuré sur les faits de la semaine.
    const weekData: WeekData = {
      facts: collected.facts,
      activeDays: factActiveDays(collected.facts),
      expenses: collected.expenses.map(({ day, category }: ExpenseDay) => ({
        day,
        category,
      })),
    };
    const quests = firstThreePerWeek(questRows)
      .map((row) => toQuest(row, today, weekData))
      .filter((quest): quest is QuestView => quest !== null);
    const weekOf = new Map(
      questRows.map((row) => [row.id, dbDateToDay(row.weekStart)]),
    );
    const questFacts: XpFact[] = quests
      .filter((quest) => quest.state.done)
      .map((quest) => {
        const end = shiftDay(weekOf.get(quest.id)!, 6);
        return {
          source: 'QUEST',
          key: quest.id,
          day: end < today ? end : today,
          reward: quest.xp,
          label: quest.title,
        };
      });

    const plan = planLedger({
      existing: existing.map((event) => ({
        source: event.source,
        key: event.sourceKey,
        day: dbDateToDay(event.day),
        amount: event.amount,
        revoked: event.revokedAt !== null,
      })),
      facts: [...collected.facts, ...questFacts],
      windowStart: from,
      startDay,
    });

    const now = new Date();
    if (plan.revoke.length > 0 || plan.gains.length > 0) {
      const bySource = new Map<XpSourceKey, string[]>();
      for (const { source, key } of plan.revoke)
        bySource.set(source, [...(bySource.get(source) ?? []), key]);
      const fresh = plan.gains.filter((gain) => !gain.restore);
      const restored = plan.gains.filter((gain) => gain.restore);
      await prisma.$transaction([
        ...[...bySource].map(([source, keys]) =>
          prisma.xpEvent.updateMany({
            where: {
              userId,
              source: source as XpSource,
              sourceKey: { in: keys },
              revokedAt: null,
            },
            data: { revokedAt: now },
          }),
        ),
        prisma.xpEvent.createMany({
          data: fresh.map((gain) => ({
            userId,
            source: gain.source as XpSource,
            sourceKey: gain.key,
            day: dayToDbDate(gain.day),
            base: gain.base,
            bonus: gain.bonus,
            multiplier: gain.multiplier,
            amount: gain.amount,
            backfill: gain.backfill,
            label: gain.label?.slice(0, 120) ?? null,
            // Rattrapage : pas de goutte qui tombe pour l'historique.
            seenAt: gain.backfill || full ? now : null,
          })),
          skipDuplicates: true,
        }),
        ...restored.map((gain) =>
          prisma.xpEvent.update({
            where: {
              userId_source_sourceKey: {
                userId,
                source: gain.source as XpSource,
                sourceKey: gain.key,
              },
            },
            data: {
              revokedAt: null,
              seenAt: null,
              day: dayToDbDate(gain.day),
              base: gain.base,
              bonus: gain.bonus,
              multiplier: gain.multiplier,
              amount: gain.amount,
            },
          }),
        ),
      ]);
    }

    // Rien de nouveau (le cas courant) : l'historique déjà lu suffit.
    const changed = plan.revoke.length > 0 || plan.gains.length > 0;
    const events = (
      changed
        ? await prisma.xpEvent.findMany({
            where: { userId },
            select: {
              source: true,
              day: true,
              amount: true,
              revokedAt: true,
              label: true,
            },
          })
        : existing
    ).filter((event) => event.revokedAt === null);
    const xp = events.reduce((total, event) => total + event.amount, 0);
    const countBySource: Partial<Record<XpSourceKey, number>> = {};
    let meditation = 0;
    for (const event of events) {
      const source = event.source as XpSourceKey;
      countBySource[source] = (countBySource[source] ?? 0) + 1;
      const label = event.label?.toLowerCase();
      if (
        source === 'HABIT' &&
        label &&
        MEDITATION_WORDS.some((word) => label.includes(word.toLowerCase()))
      )
        meditation += 1;
    }
    const level = Math.max(progress.level, levelFromXp(xp));
    const seenLevel = full ? level : progress.seenLevel;
    if (xp !== progress.xp || level !== progress.level || full) {
      await prisma.userProgress.update({
        where: { userId },
        data: { xp, level, seenLevel, ...(full ? { backfilledAt: now } : {}) },
      });
    }

    const streak = globalStreak(
      activeDays(
        events.map((e) => ({
          source: e.source,
          day: dbDateToDay(e.day),
          revoked: false,
        })),
      ),
      today,
    );

    // Badges : obtenus une fois pour toutes.
    const progressList = badgeProgress({
      counts: countBySource,
      meditation,
      bestStreak: streak.best,
      questsDone: countBySource.QUEST ?? 0,
      level,
    });
    const earned = progressList
      .filter((badge) => badge.earned)
      .map((badge) => badge.key);
    if (earned.length > 0)
      await prisma.userBadge.createMany({
        data: earned.map((key) => ({ userId, key })),
        skipDuplicates: true,
      });
    const unlocked = await prisma.userBadge.findMany({
      where: { userId },
      select: { key: true, unlockedAt: true },
    });
    const unlockedAt = new Map(
      unlocked.map((badge) => [badge.key, badge.unlockedAt]),
    );

    return {
      clock,
      modules,
      aspirations,
      xp,
      level,
      seenLevel,
      accent: isAccentKey(progress.accent) ? progress.accent : 'green',
      titles: titlesSchema.parse(progress.titles),
      titlesKey: progress.titlesKey,
      titlesTriedAt: progress.titlesTriedAt,
      streak,
      quests: quests.filter(
        (quest) => weekOf.get(quest.id) === weekStart(today),
      ),
      weekData,
      badges: progressList.map((badge) => ({
        ...badge,
        // Un badge obtenu le reste, même si une action a été annulée depuis.
        earned: badge.earned || unlockedAt.has(badge.key),
        unlockedAt: unlockedAt.get(badge.key) ?? null,
      })),
    };
  },
);

// ─── Quêtes de la semaine ───────────────────────────────────

const questFlight = singleFlight<QuestView[]>();

/** Ordre de préférence quand l'IA ne répond pas. */
const FALLBACK_ORDER: QuestMetric[] = [
  'HABIT_CHECKS',
  'READING_DAYS',
  'WORKOUTS',
  'MEALS_COOKED',
  'ACTIVE_DAYS',
  'TASKS_DONE',
  'CHECKINS',
  'NO_SPEND_WEEKEND',
];

/** Les 3 quêtes de la semaine en cours (générées au premier passage de la semaine). */
export async function ensureWeekQuests(userId: string): Promise<QuestView[]> {
  const sync = await syncProgress(userId);
  // Les intentions de la revue s'ajoutent aux 3 quêtes IA (elles ne les remplacent pas).
  const intentions = sync.quests.filter(
    (quest) => quest.origin === 'INTENTION',
  );
  if (sync.quests.some((quest) => quest.origin === 'AI')) return sync.quests;
  const monday = weekStart(sync.clock.today);
  return questFlight(`${userId}:${monday}`, async () => {
    const already = await prisma.quest.count({
      where: { userId, weekStart: dayToDbDate(monday), origin: 'AI' },
    });
    if (already > 0) return sync.quests;

    const options: QuestOption[] = availableMetrics(sync.modules).map(
      (metric) => {
        const usual = baseline(metric, monday, sync.weekData);
        const range = targetRange(metric, usual);
        return { metric, min: range.min, max: range.max, usualPerWeek: usual };
      },
    );
    const drafts = (await generateQuestDrafts(userId, options)) ?? [];
    const chosen = drafts.filter((draft) =>
      options.some((o) => o.metric === draft.metric),
    );
    for (const metric of FALLBACK_ORDER) {
      if (chosen.length >= 3) break;
      if (
        options.some((o) => o.metric === metric) &&
        !chosen.some((c) => c.metric === metric)
      )
        chosen.push({ metric, target: 0, title: '', category: null });
    }
    const rows = chosen.slice(0, 3).map((draft) => {
      const usual =
        options.find((o) => o.metric === draft.metric)?.usualPerWeek ?? 0;
      const target = clampTarget(
        draft.metric,
        usual,
        draft.target || targetRange(draft.metric, usual).min,
      );
      return {
        userId,
        weekStart: dayToDbDate(monday),
        metric: draft.metric,
        target,
        xp: questReward(draft.metric, target),
        // Vide : l'interface affiche un titre par défaut (traduit).
        title: draft.title,
        scope: { category: draft.category },
      };
    });
    await prisma.quest.createMany({ data: rows });
    const created = await prisma.quest.findMany({
      where: { userId, weekStart: dayToDbDate(monday), origin: 'AI' },
      orderBy: { createdAt: 'asc' },
      take: 3,
    });
    return [
      ...created
        .map((row) => toQuest(row, sync.clock.today, sync.weekData))
        .filter((quest): quest is QuestView => quest !== null),
      ...intentions,
    ];
  });
}

// ─── Titres des paliers ─────────────────────────────────────

const titleFlight = singleFlight<TitleEntry[]>();

const titlesKeyOf = (locale: string, aspirations: string[]) =>
  `${locale}|${[...aspirations].sort().join(',')}`;

/**
 * Titres personnalisés (IA, une fois pour tous les paliers, puis stockés). Si les aspirations
 * ou la langue changent, les paliers à venir sont réécrits ; ceux déjà obtenus restent.
 * Une génération ratée n'est retentée qu'une heure plus tard (titres par défaut en attendant).
 */
export async function ensureTitles(userId: string): Promise<TitleEntry[]> {
  const sync = await syncProgress(userId);
  const key = titlesKeyOf(sync.clock.locale, sync.aspirations);
  if (sync.titlesKey === key && sync.titles.length === TITLE_TIERS.length)
    return sync.titles;
  if (
    sync.titlesTriedAt &&
    Date.now() - sync.titlesTriedAt.getTime() < 3_600_000
  )
    return sync.titles;
  return titleFlight(userId, async () => {
    const keep = sync.titles.filter((title) => title.level <= sync.level);
    const titles = await generateTitles(userId, keep);
    await prisma.userProgress.update({
      where: { userId },
      data: titles
        ? { titles, titlesKey: key, titlesTriedAt: new Date() }
        : { titlesTriedAt: new Date() },
    });
    return titles ?? sync.titles;
  });
}

/** Titre d'un niveau (null : pas encore écrit → titre par défaut traduit). */
export function titleFor(titles: TitleEntry[], level: number): string | null {
  return titles.find((title) => title.level === tierFor(level))?.title ?? null;
}

export function nextTitle(
  titles: TitleEntry[],
  level: number,
): { level: number; title: string | null } | null {
  const tier = nextTier(level);
  if (tier === null) return null;
  return {
    level: tier,
    title: titles.find((title) => title.level === tier)?.title ?? null,
  };
}

// ─── Historique, retours, réglages ──────────────────────────

export async function recentXp(userId: string, take = 40) {
  return prisma.xpEvent.findMany({
    where: { userId },
    orderBy: [{ day: 'desc' }, { createdAt: 'desc' }],
    take,
    select: {
      id: true,
      source: true,
      label: true,
      day: true,
      base: true,
      bonus: true,
      multiplier: true,
      amount: true,
      backfill: true,
      revokedAt: true,
    },
  });
}

export type XpFeedback = {
  gains: { id: string; amount: number; source: XpSourceKey }[];
  xp: number;
  level: number;
  ratio: number;
  /** XP du niveau en cours (pour remonter la jauge d'avant le gain). */
  span: number;
  accent: AccentKey;
  levelUp: { level: number; title: string | null } | null;
};

/** Gains pas encore montrés (goutte) et passage de niveau pas encore vu. */
export async function pendingFeedback(userId: string): Promise<XpFeedback> {
  const sync = await syncProgress(userId);
  const gains = await prisma.xpEvent.findMany({
    where: {
      userId,
      seenAt: null,
      revokedAt: null,
      backfill: false,
      createdAt: { gte: new Date(Date.now() - 86_400_000) },
    },
    orderBy: { createdAt: 'asc' },
    take: 10,
    select: { id: true, amount: true, source: true },
  });
  const info = levelInfo(sync.xp, sync.level);
  return {
    gains,
    xp: sync.xp,
    level: info.level,
    ratio: info.ratio,
    span: info.span,
    accent: sync.accent,
    levelUp:
      sync.level > sync.seenLevel
        ? { level: sync.level, title: titleFor(sync.titles, sync.level) }
        : null,
  };
}

export async function markFeedbackSeen(
  userId: string,
  ids: string[],
  level: number | null,
) {
  await prisma.$transaction([
    prisma.xpEvent.updateMany({
      where: { userId, id: { in: ids }, seenAt: null },
      data: { seenAt: new Date() },
    }),
    ...(level !== null
      ? [
          prisma.userProgress.updateMany({
            where: { userId, seenLevel: { lt: level } },
            data: { seenLevel: level },
          }),
        ]
      : []),
  ]);
}

export async function setAccent(userId: string, accent: AccentKey) {
  await prisma.userProgress.update({ where: { userId }, data: { accent } });
}

// ─── Détail d'une quête ─────────────────────────────────────

export type QuestDetail = QuestView & {
  weekStart: LocalDay;
  /** Actions de la semaine qui comptent pour cette quête. */
  counted: {
    day: LocalDay;
    label: string | null;
    source: XpSourceKey | null;
  }[];
};

export async function getQuestDetail(
  userId: string,
  questId: string,
): Promise<QuestDetail | null> {
  const [sync, row] = await Promise.all([
    syncProgress(userId),
    prisma.quest.findFirst({ where: { id: questId, userId } }),
  ]);
  if (!row) return null;
  const quest = toQuest(row, sync.clock.today, sync.weekData);
  if (!quest) return null;
  const start = dbDateToDay(row.weekStart);
  const end = shiftDay(start, 6);
  const inWeek = (day: LocalDay) => day >= start && day <= end;
  const source = METRICS[quest.metric].source;
  let counted: QuestDetail['counted'] = [];
  if (source)
    counted = sync.weekData.facts
      .filter((fact) => fact.source === source && inWeek(fact.day))
      .map((fact) => ({ day: fact.day, label: fact.label ?? null, source }));
  else if (quest.metric === 'ACTIVE_DAYS')
    counted = [...sync.weekData.activeDays]
      .filter(inWeek)
      .map((day) => ({ day, label: null, source: null }));
  return {
    ...quest,
    weekStart: start,
    counted: counted.sort((a, b) => a.day.localeCompare(b.day)),
  };
}
