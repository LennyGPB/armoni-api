import { tool, type ToolSet } from 'ai';
import { z } from 'zod';

import { daysBetween, shiftDay, type LocalDay } from '../daily/day.js';

import {
  ACTIVITY_KINDS,
  activityCount,
  CORRELATION_FACTORS,
  CORRELATION_OUTCOMES,
  correlate,
  dayPlan,
  envelopeStatus,
  expenseTotals,
  habitStatus,
  patterns,
  PERIODS,
  readingStatus,
  resolvePeriod,
  tripsStatus,
  type Range,
} from './compute.js';
import {
  DOC_KINDS,
  type BrainDataset,
  type BrainDoc,
  type DocKind,
} from './dataset.js';
import { latestDocs, searchDocs } from './search.js';

/** Source citable sous une réponse (cliquable). */
export type BrainSource = {
  ref: string;
  kind: DocKind;
  title: string;
  day: LocalDay | null;
  href: string | null;
};

/** Numérote les éléments renvoyés au modèle (s1, s2…) : il les cite, l'interface les affiche. */
export class SourceRegistry {
  private byKey = new Map<string, BrainSource>();
  add(source: Omit<BrainSource, 'ref'> & { id: string }): string {
    const key = `${source.kind}:${source.id}`;
    const existing = this.byKey.get(key);
    if (existing) return existing.ref;
    const ref = `s${this.byKey.size + 1}`;
    this.byKey.set(key, {
      ref,
      kind: source.kind,
      title: source.title,
      day: source.day,
      href: source.href,
    });
    return ref;
  }
  addDoc(doc: BrainDoc): string {
    return this.add(doc);
  }
  all(): BrainSource[] {
    return [...this.byKey.values()];
  }
}

const money = (minor: number) => (minor / 100).toFixed(2);

const periodInput = {
  period: z
    .enum(PERIODS)
    .describe(
      'Named period, computed by the app. Use custom only with explicit dates.',
    ),
  from: z.string().nullable().optional().describe('custom only: YYYY-MM-DD'),
  to: z.string().nullable().optional().describe('custom only: YYYY-MM-DD'),
};

const rangeOnly = (
  ds: BrainDataset,
  input: {
    period: (typeof PERIODS)[number];
    from?: string | null;
    to?: string | null;
  },
): Range =>
  resolvePeriod(input.period, ds.today, { from: input.from, to: input.to });

/** La période et son nombre de jours (le modèle ne recalcule jamais une durée). */
const rangeOf = (ds: BrainDataset, input: Parameters<typeof rangeOnly>[1]) => {
  const range = rangeOnly(ds, input);
  return { ...range, days: daysBetween(range.from, range.to) + 1 };
};

const excerpt = (text: string) =>
  text.length > 280 ? `${text.slice(0, 277)}…` : text;

export type ProposedInstruction = { instruction: string };

/**
 * Outils du chat. Chaque résultat porte ses sources (ref) : le modèle les cite entre crochets.
 * `propose_actions` ne change rien : la consigne part vers l'écran de validation du dump.
 */
export function buildBrainTools(
  ds: BrainDataset,
  sources: SourceRegistry,
  onAction: (action: ProposedInstruction) => void,
): ToolSet {
  const docRef = (doc: BrainDoc) => sources.addDoc(doc);
  const findDoc = (kind: DocKind, id: string) =>
    ds.docs.find((doc) => doc.kind === kind && doc.id === id);
  const refFor = (
    kind: DocKind,
    id: string,
    fallback: Omit<BrainSource, 'ref' | 'kind'>,
  ) => {
    const doc = findDoc(kind, id);
    return doc ? docRef(doc) : sources.add({ id, kind, ...fallback });
  };

  return {
    search: tool({
      description:
        "Search EVERYTHING the user stored (dumps, notes, book quotes and thoughts, tasks, expenses, meals, workouts, habits, trips, trip moments, bookings, briefs, check-ins, books, moods, gratitude notes, nights of sleep, pets and their care, couple wishes and dates). Search by meaning: pass several terms (synonyms, related words, places, names, both French and English, singular), e.g. for 'mon voyage au Japon' → ['japon','japan','kyoto','tokyo','osaka']. Leave terms empty to get the latest items of the given kinds.",
      inputSchema: z.object({
        terms: z.array(z.string()).max(10),
        kinds: z.array(z.enum(DOC_KINDS)).nullable().optional(),
        period: z.enum(PERIODS).nullable().optional(),
        from: z.string().nullable().optional(),
        to: z.string().nullable().optional(),
      }),
      execute: async (input) => {
        const range = input.period
          ? rangeOf(ds, {
              period: input.period,
              from: input.from,
              to: input.to,
            })
          : null;
        const options = {
          kinds: input.kinds ?? undefined,
          from: range?.from,
          to: range?.to,
          limit: 8,
        };
        const found =
          input.terms.length > 0
            ? searchDocs(ds.docs, input.terms, options)
            : latestDocs(ds.docs, options);
        return {
          results: found.map((doc) => ({
            ref: docRef(doc),
            kind: doc.kind,
            title: doc.title,
            text: excerpt(doc.text),
            day: doc.day,
          })),
          ...(found.length === 0 ? { note: 'nothing_found' } : {}),
        };
      },
    }),

    expenses: tool({
      description: `Spending totals computed by the app, in ${ds.currency}, for a period (optionally one category: groceries, food (restaurants & cafés), leisure, transport, housing, subscriptions, shopping, health, travel, gifts, other). Refunds are deducted.`,
      inputSchema: z.object({
        ...periodInput,
        category: z.string().nullable().optional(),
      }),
      execute: async (input) => {
        const range = rangeOf(ds, input);
        const totals = expenseTotals(ds, range, input.category);
        return {
          range,
          currency: ds.currency,
          total: money(totals.total),
          count: totals.count,
          byCategory: totals.byCategory.map((c) => ({
            category: c.category,
            total: money(c.total),
          })),
          largest: totals.largest.map((e) => ({
            ref: refFor('expense', e.id, {
              title: e.label,
              day: e.day,
              href: `/budget/category/${e.category}`,
            }),
            label: e.label,
            amount: money(e.amount),
            day: e.day,
          })),
        };
      },
    }),

    budget_status: tool({
      description:
        'Current budget envelopes (this week / this month): amount, spent, left, percent.',
      inputSchema: z.object({}),
      execute: async () => ({
        currency: ds.currency,
        envelopes: envelopeStatus(ds).map((e) => ({
          ...e,
          amount: money(e.amount),
          spent: money(e.spent),
          left: money(e.left),
        })),
        ...(ds.envelopes.length === 0 ? { note: 'no_envelope' } : {}),
      }),
    }),

    activity: tool({
      description:
        'Count what the user did over a period: workouts, reading_sessions, habit_checks (optionally one habit by name), meals_cooked, tasks_done, checkins, books_finished. Returns the count, distinct days and the latest items.',
      inputSchema: z.object({
        kind: z.enum(ACTIVITY_KINDS),
        habit: z.string().nullable().optional(),
        ...periodInput,
      }),
      execute: async (input) => {
        const range = rangeOf(ds, input);
        const result = activityCount(ds, input.kind, range, input.habit);
        const kind: DocKind =
          input.kind === 'workouts'
            ? 'workout'
            : input.kind === 'reading_sessions'
              ? 'reading'
              : input.kind === 'tasks_done'
                ? 'task'
                : input.kind === 'checkins'
                  ? 'checkin'
                  : input.kind === 'books_finished'
                    ? 'book'
                    : input.kind === 'habit_checks'
                      ? 'habit'
                      : 'meal';
        return {
          range,
          count: result.count,
          distinctDays: result.days,
          items: result.items.map((item) => ({
            ref:
              kind === 'habit'
                ? refFor('habit', item.id.split(':')[0], {
                    title: item.title,
                    day: null,
                    href: `/routines/${item.id.split(':')[0]}`,
                  })
                : refFor(kind, item.id, {
                    title: item.title,
                    day: item.day,
                    href: null,
                  }),
            title: item.title,
            day: item.day,
          })),
        };
      },
    }),

    habits: tool({
      description:
        "Habits with their current streak, best streak, jokers left this month and 30-day regularity. Optionally filter by name (e.g. 'méditation').",
      inputSchema: z.object({ name: z.string().nullable().optional() }),
      execute: async (input) => {
        const list = habitStatus(ds, input.name);
        return {
          habits: list.map((h) => ({
            ref: refFor('habit', h.id, {
              title: h.name,
              day: null,
              href: `/routines/${h.id}`,
            }),
            ...h,
            id: undefined,
          })),
          ...(list.length === 0 ? { note: 'no_matching_habit' } : {}),
        };
      },
    }),

    day_plan: tool({
      description:
        "What is planned for a day: tasks (with times), overdue tasks (today only), habits, planned workout, meals of the meal plan, books in progress, ongoing trip. Use it for 'what should I do', 'what do I eat tonight'.",
      inputSchema: z.object({
        day: z.string().describe('"today", "tomorrow" or YYYY-MM-DD'),
      }),
      execute: async (input) => {
        const day =
          input.day === 'today'
            ? ds.today
            : input.day === 'tomorrow'
              ? shiftDay(ds.today, 1)
              : /^\d{4}-\d{2}-\d{2}$/.test(input.day)
                ? input.day
                : ds.today;
        const plan = dayPlan(ds, day);
        return {
          ...plan,
          tasks: plan.tasks.map((t) => ({
            ...t,
            ref: refFor('task', t.id, { title: t.title, day, href: '/' }),
          })),
          overdueTasks: plan.overdueTasks.map((t) => ({
            ...t,
            ref: refFor('task', t.id, {
              title: t.title,
              day: t.day,
              href: '/',
            }),
          })),
          habits: plan.habits.map((h) => ({
            ...h,
            ref: refFor('habit', h.id, {
              title: h.name,
              day: null,
              href: `/routines/${h.id}`,
            }),
          })),
          meals: plan.meals.map((m) => ({
            ...m,
            ref: sources.add({
              id: m.id,
              kind: 'meal',
              title: m.title,
              day,
              href: `/food/recipe/${m.id}`,
            }),
          })),
          currentBooks: plan.currentBooks.map((b) => ({
            ...b,
            ref: refFor('book', b.id, {
              title: b.title,
              day: null,
              href: '/reading',
            }),
          })),
        };
      },
    }),

    reading: tool({
      description:
        "Reading status: books in progress, to-read list, recently finished (with rating), and the app's current book recommendations.",
      inputSchema: z.object({}),
      execute: async () => {
        const status = readingStatus(ds);
        const book = (b: BrainDataset['books'][number]) => ({
          ref: refFor('book', b.id, {
            title: b.title,
            day: b.finishedDay,
            href: `/reading/${b.bookId}`,
          }),
          title: b.title,
          author: b.author,
          progressPercent: b.progressPercent,
          finishedDay: b.finishedDay,
          rating: b.rating,
        });
        return {
          current: status.current.map(book),
          toRead: status.toRead.map(book),
          recentlyFinished: status.recentlyFinished.map(book),
          recommendations: status.recommendations.map((r) => ({
            ref: sources.add({
              id: r.bookId,
              kind: 'book',
              title: r.title,
              day: null,
              href: `/reading/${r.bookId}`,
            }),
            title: r.title,
            author: r.author,
            reason: r.reason,
          })),
        };
      },
    }),

    trips: tool({
      description: 'Trips: ongoing, upcoming (with dates), past, and ideas.',
      inputSchema: z.object({}),
      execute: async () => {
        const status = tripsStatus(ds);
        const trip = (t: BrainDataset['trips'][number]) => ({
          ref: refFor('trip', t.id, {
            title: t.title,
            day: t.startDay,
            href: `/travel/${t.id}`,
          }),
          title: t.title,
          destination: t.destination,
          startDay: t.startDay,
          endDay: t.endDay,
        });
        return {
          ongoing: status.ongoing.map(trip),
          upcoming: status.upcoming.map(trip),
          past: status.past.map(trip),
          ideas: status.ideas.map(trip),
        };
      },
    }),

    progress: tool({
      description:
        "The user's FLUID progress: level, total XP, current global streak (days in a row with at least one action) and best streak.",
      inputSchema: z.object({}),
      execute: async () => ds.progress ?? { note: 'no_progress_yet' },
    }),

    patterns: tool({
      description:
        'When the user tends to do something (by weekday, and by moment of the day for reading). Only meaningful when enoughData is true; otherwise say there is not enough data yet.',
      inputSchema: z.object({ kind: z.enum(ACTIVITY_KINDS), ...periodInput }),
      execute: async (input) => ({
        range: rangeOf(ds, input),
        ...patterns(ds, input.kind, rangeOf(ds, input)),
      }),
    }),

    correlate: tool({
      description:
        'Compare the evening check-in (energy 1-5, or share of good-mood days) on days with vs without an activity, and the day after. Sleep is NOT tracked. Only conclude when enoughData is true, and stay cautious (correlation, not cause).',
      inputSchema: z.object({
        factor: z.enum(CORRELATION_FACTORS),
        outcome: z.enum(CORRELATION_OUTCOMES),
        habit: z.string().nullable().optional(),
        ...periodInput,
      }),
      execute: async (input) => ({
        range: rangeOf(ds, input),
        ...correlate(
          ds,
          input.factor,
          input.outcome,
          rangeOf(ds, input),
          input.habit,
        ),
      }),
    }),

    propose_actions: tool({
      description:
        "When the user asks you to DO something (add a workout, a task, an expense, a note, pause a habit, plan a trip…): write ONE clear, self-contained instruction in the user's language, with explicit dates (e.g. 'Ajoute une séance de course à pied demain matin (jeudi 4 décembre)'). The app shows it on the validation screen: nothing changes without the user's approval. Never say it is done.",
      inputSchema: z.object({ instruction: z.string().min(3).max(500) }),
      execute: async (input) => {
        onAction({ instruction: input.instruction.trim() });
        return { status: 'shown_to_user_for_validation' };
      },
    }),
  };
}
