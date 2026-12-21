import { z } from 'zod';

import { briefContentSchema } from '../brief/schema.js';
import type { UserClock } from '../daily/clock.js';
import { dbDateToDay, localDay, localTime, shiftDay } from '../daily/day.js';
import { prisma } from '../prisma/client.js';
import { syncProgress } from '../progress/service.js';
import { lifeDocs } from './life-docs.server.js';
import { getMainCurrency } from '../modules/budget/service.js';
import { mealPlanScope } from '../modules/food/household.js';
import { mealsSchema } from '../modules/food/types.js';
import { isModuleKey } from '../modules/keys.js';
import { readPauses } from '../modules/routines/service.js';
import { getActivePlan } from '../modules/sport/service.js';

import type { BrainDataset, BrainDoc } from './dataset.js';
import { openModules } from '../premium/access.js';

/** Historique chargé pour une question : large, mais borné (données personnelles). */
const HISTORY_DAYS = 400;

const taskData = z.object({ time: z.string().nullable().optional() }).catch({});
const readingData = z
  .object({
    bookId: z.string().nullable().optional(),
    pages: z.number().nullable().optional(),
  })
  .catch({});
const noteData = z.object({ content: z.string().optional() }).catch({});

/** Charge tout ce que le chat peut consulter pour un utilisateur. */
export async function loadBrainDataset(
  clock: UserClock,
): Promise<BrainDataset> {
  const { userId, timeZone, today } = clock;
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
  const sinceDay = shiftDay(today, -HISTORY_DAYS);
  const day = (date: Date) => localDay(date, timeZone);
  const plansScope = await mealPlanScope(userId);

  const [
    modules,
    currency,
    dumps,
    items,
    bookNotes,
    expenses,
    envelopes,
    workouts,
    plan,
    habits,
    mealPlans,
    checkins,
    userBooks,
    recommendations,
    trips,
    briefs,
    progress,
  ] = await Promise.all([
    openModules(
      userId,
      prisma.userModule.findMany({
        where: { userId, enabled: true },
        select: { key: true },
      }),
    ),
    getMainCurrency(userId),
    prisma.dump.findMany({
      where: { userId, createdAt: { gte: since }, status: { not: 'FAILED' } },
      orderBy: { createdAt: 'desc' },
      take: 600,
      select: { id: true, input: true, createdAt: true },
    }),
    prisma.item.findMany({
      where: {
        userId,
        type: { in: ['TASK', 'NOTE', 'READING_LOG', 'MEAL'] },
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'desc' },
      take: 2000,
      select: {
        id: true,
        type: true,
        title: true,
        data: true,
        date: true,
        taskStatus: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prisma.bookNote.findMany({
      where: { userId },
      select: {
        id: true,
        kind: true,
        content: true,
        page: true,
        createdAt: true,
        bookId: true,
        book: { select: { title: true } },
      },
    }),
    prisma.expense.findMany({
      where: { userId, date: { gte: since } },
      select: {
        id: true,
        date: true,
        category: true,
        kind: true,
        mainMinor: true,
        label: true,
      },
    }),
    prisma.budgetEnvelope.findMany({
      where: { userId },
      select: { period: true, category: true, amountMinor: true },
    }),
    prisma.workout.findMany({
      where: { userId, date: { gte: since } },
      select: {
        id: true,
        date: true,
        title: true,
        durationMin: true,
        notes: true,
      },
    }),
    getActivePlan(userId),
    prisma.habit.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        status: true,
        frequency: true,
        timesPerWeek: true,
        weekdays: true,
        pauses: true,
        moment: true,
        targetMinutes: true,
        adjustDismissedAt: true,
        createdAt: true,
        checks: { where: { date: { gte: since } }, select: { date: true } },
      },
    }),
    prisma.mealPlan.findMany({
      where: { AND: [plansScope, { createdAt: { gte: since } }] },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, weekStart: true, meals: true, active: true },
    }),
    prisma.checkin.findMany({
      where: { userId, completedAt: { gte: since } },
      select: { id: true, date: true, mood: true, energy: true, answers: true },
    }),
    prisma.userBook.findMany({
      where: { userId },
      select: {
        id: true,
        bookId: true,
        status: true,
        progressPercent: true,
        finishedAt: true,
        rating: true,
        book: { select: { title: true, authors: true, description: true } },
      },
    }),
    prisma.bookRecommendation.findMany({
      where: { userId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: {
        reason: true,
        bookId: true,
        book: { select: { title: true, authors: true } },
      },
    }),
    prisma.trip.findMany({
      where: { userId },
      select: {
        id: true,
        title: true,
        destination: true,
        status: true,
        startDate: true,
        endDate: true,
        notes: true,
        journal: true,
        moments: { select: { id: true, date: true, text: true } },
        bookings: {
          select: {
            id: true,
            kind: true,
            title: true,
            date: true,
            reference: true,
          },
        },
      },
    }),
    prisma.brief.findMany({
      where: {
        userId,
        date: { gte: new Date(`${shiftDay(today, -60)}T00:00:00Z`) },
      },
      select: { id: true, date: true, content: true },
    }),
    syncProgress(userId).catch(() => null),
  ]);

  const docs: BrainDoc[] = [];

  for (const dump of dumps)
    docs.push({
      id: dump.id,
      kind: 'dump',
      title: dump.input.slice(0, 80),
      text: dump.input,
      day: day(dump.createdAt),
      href: '/dumps',
    });

  const readings: BrainDataset['readings'] = [];
  const tasks: BrainDataset['tasks'] = [];
  for (const item of items) {
    if (item.type === 'NOTE') {
      const content = noteData.parse(item.data).content ?? item.title;
      docs.push({
        id: item.id,
        kind: 'note',
        title: item.title,
        text: content,
        day: day(item.createdAt),
        href: '/dumps',
      });
    } else if (item.type === 'TASK') {
      const dueDay = item.date ? day(item.date) : null;
      const time =
        taskData.parse(item.data).time ??
        (item.date ? localTime(item.date, timeZone) : null);
      tasks.push({
        id: item.id,
        title: item.title,
        status: item.taskStatus ?? 'TODO',
        day: dueDay,
        time: time && time !== '00:00' ? time : null,
        doneDay: item.completedAt ? day(item.completedAt) : null,
      });
      docs.push({
        id: item.id,
        kind: 'task',
        title: item.title,
        text: item.taskStatus === 'DONE' ? 'done fait' : '',
        day: item.completedAt
          ? day(item.completedAt)
          : (dueDay ?? day(item.createdAt)),
        href: '/',
      });
    } else if (item.type === 'READING_LOG') {
      const data = readingData.parse(item.data);
      const at = item.date ?? item.createdAt;
      readings.push({
        id: item.id,
        day: day(at),
        hour: Number(localTime(item.createdAt, timeZone).slice(0, 2)),
        book: item.title,
        bookId: data.bookId ?? null,
        pages: data.pages ?? null,
      });
      docs.push({
        id: item.id,
        kind: 'reading',
        title: item.title,
        text: 'lecture reading session',
        day: day(at),
        href: data.bookId ? `/reading/${data.bookId}` : '/reading',
      });
    } else if (item.type === 'MEAL') {
      docs.push({
        id: item.id,
        kind: 'meal',
        title: item.title,
        text: 'repas meal',
        day: item.date ? day(item.date) : day(item.createdAt),
        href: '/food',
      });
    }
  }

  for (const note of bookNotes)
    docs.push({
      id: note.id,
      kind: note.kind === 'QUOTE' ? 'quote' : 'thought',
      title: note.book.title,
      text: `${note.content}${note.page ? ` (p. ${note.page})` : ''}`,
      day: day(note.createdAt),
      href: `/reading/${note.bookId}`,
    });

  const expenseLines: BrainDataset['expenses'] = expenses.map((e) => ({
    id: e.id,
    day: dbDateToDay(e.date),
    category: e.category,
    amount: e.kind === 'REFUND' ? -e.mainMinor : e.mainMinor,
    label: e.label,
  }));
  for (const e of expenses)
    docs.push({
      id: e.id,
      kind: 'expense',
      title: e.label,
      text: e.category,
      day: dbDateToDay(e.date),
      href: `/budget/category/${e.category}`,
    });

  for (const w of workouts)
    docs.push({
      id: w.id,
      kind: 'workout',
      title: w.title,
      text: `sport séance workout ${w.notes ?? ''}`,
      day: dbDateToDay(w.date),
      href: '/sport/history',
    });

  const habitRows: BrainDataset['habits'] = habits.map((h) => ({
    id: h.id,
    name: h.name,
    status: h.status,
    frequency: h.frequency,
    timesPerWeek: h.timesPerWeek,
    weekdays: h.weekdays,
    startDay: day(h.createdAt),
    pauses: readPauses(h.pauses),
    checks: h.checks.map((c) => dbDateToDay(c.date)).sort(),
    moment: h.moment,
    targetMinutes: h.targetMinutes,
    adjustDismissedDay: h.adjustDismissedAt ? day(h.adjustDismissedAt) : null,
  }));
  for (const h of habits)
    docs.push({
      id: h.id,
      kind: 'habit',
      title: h.name,
      text: 'habitude habit routine',
      day: day(h.createdAt),
      href: `/routines/${h.id}`,
    });

  const meals: BrainDataset['meals'] = [];
  for (const mealPlan of mealPlans) {
    const parsed = mealsSchema.safeParse(mealPlan.meals);
    if (!parsed.success) continue;
    const start = dbDateToDay(mealPlan.weekStart);
    for (const meal of parsed.data) {
      const mealDay = shiftDay(start, meal.day - 1);
      // Plusieurs plans pour une même semaine : seul l'actif (ou le plus récent) compte.
      if (meals.some((m) => m.day === mealDay && m.slot === meal.slot))
        continue;
      meals.push({
        id: meal.id,
        day: mealDay,
        slot: meal.slot,
        title: meal.recipe.title,
        status: meal.status,
        minutes: meal.recipe.minutes,
      });
      docs.push({
        id: `${mealPlan.id}:${meal.id}`,
        kind: 'meal',
        title: meal.recipe.title,
        text: meal.recipe.ingredients.map((i) => i.name).join(' '),
        day: mealDay,
        href: mealPlan.active ? `/food/recipe/${meal.id}` : '/food',
      });
    }
  }

  for (const c of checkins)
    docs.push({
      id: c.id,
      kind: 'checkin',
      title: c.mood,
      text: JSON.stringify(c.answers ?? {}).slice(0, 400),
      day: dbDateToDay(c.date),
      href: '/briefs',
    });

  docs.push(
    ...(await lifeDocs(
      userId,
      today,
      modules.map((m) => m.key),
    )),
  );

  for (const book of userBooks)
    docs.push({
      id: book.id,
      kind: 'book',
      title: book.book.title,
      text: `${book.book.authors.join(' ')} ${book.book.description?.slice(0, 300) ?? ''}`,
      day: book.finishedAt ? day(book.finishedAt) : null,
      href: `/reading/${book.bookId}`,
    });

  for (const trip of trips) {
    docs.push({
      id: trip.id,
      kind: 'trip',
      title: trip.title,
      text: `${trip.destination} ${trip.notes ?? ''} ${trip.journal ?? ''}`,
      day: trip.startDate ? dbDateToDay(trip.startDate) : null,
      href: `/travel/${trip.id}`,
    });
    for (const moment of trip.moments)
      docs.push({
        id: moment.id,
        kind: 'tripMoment',
        title: trip.destination,
        text: moment.text,
        day: dbDateToDay(moment.date),
        href: `/travel/${trip.id}?tab=journal`,
      });
    for (const booking of trip.bookings)
      docs.push({
        id: booking.id,
        kind: 'booking',
        title: booking.title,
        text: `${trip.destination} ${booking.kind} ${booking.reference ?? ''}`,
        day: booking.date ? dbDateToDay(booking.date) : null,
        href: `/travel/${trip.id}?tab=bookings`,
      });
  }

  for (const brief of briefs) {
    const content = briefContentSchema.safeParse(brief.content);
    if (content.success)
      docs.push({
        id: brief.id,
        kind: 'brief',
        title: content.data.text.split(/(?<=[.!?])\s/)[0] ?? '',
        text: content.data.text,
        day: dbDateToDay(brief.date),
        href: '/briefs',
      });
  }

  return {
    today,
    timeZone,
    locale: clock.locale,
    currency,
    modules: modules.map((m) => m.key).filter(isModuleKey),
    docs: docs.filter((doc) => doc.day === null || doc.day >= sinceDay),
    expenses: expenseLines,
    envelopes: envelopes.map((e) => ({
      period: e.period,
      category: e.category,
      amount: e.amountMinor,
    })),
    workouts: workouts.map((w) => ({
      id: w.id,
      day: dbDateToDay(w.date),
      title: w.title,
      durationMin: w.durationMin,
    })),
    plannedSessions: (plan?.sessions ?? []).map((s) => ({
      weekday: s.day,
      title: s.title,
      durationMin: s.durationMin,
    })),
    readings,
    habits: habitRows,
    meals,
    tasks,
    checkins: checkins.map((c) => ({
      id: c.id,
      day: dbDateToDay(c.date),
      mood: c.mood,
      energy: c.energy,
    })),
    books: userBooks.map((b) => ({
      id: b.id,
      bookId: b.bookId,
      title: b.book.title,
      author: b.book.authors[0] ?? null,
      status: b.status,
      progressPercent: b.progressPercent,
      finishedDay: b.finishedAt ? day(b.finishedAt) : null,
      rating: b.rating,
    })),
    recommendations: recommendations.map((r) => ({
      title: r.book.title,
      author: r.book.authors[0] ?? null,
      reason: r.reason,
      bookId: r.bookId,
    })),
    trips: trips.map((t) => ({
      id: t.id,
      title: t.title,
      destination: t.destination,
      status: t.status,
      startDay: t.startDate ? dbDateToDay(t.startDate) : null,
      endDay: t.endDate ? dbDateToDay(t.endDate) : null,
    })),
    progress: progress
      ? {
          level: progress.level,
          xp: progress.xp,
          streakDays: progress.streak.current,
          bestStreak: progress.streak.best,
        }
      : null,
  };
}
