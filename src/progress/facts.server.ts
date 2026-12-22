import {
  dbDateToDay,
  dayBounds,
  dayToDbDate,
  localDay,
  shiftDay,
  type LocalDay,
} from '../daily/day.js';
import { prisma } from '../prisma/client.js';
import { mealPlanScope } from '../modules/food/household.js';
import { mealsSchema } from '../modules/food/types.js';
import { weekStart } from '../modules/routines/streak.js';

import type { XpFact } from './ledger.js';
import { isAligned } from './rules.js';

export type ExpenseDay = { day: LocalDay; category: string; signed: number };

export type CollectedFacts = {
  facts: XpFact[];
  expenses: ExpenseDay[];
};

/**
 * Toutes les actions utiles trouvées en base entre `from` (null = depuis toujours) et `today`.
 * Clés stables : re-cocher une habitude rétablit le même gain au lieu d'en créer un autre.
 */
export async function collectXpFacts(input: {
  userId: string;
  timeZone: string;
  today: LocalDay;
  from: LocalDay | null;
  aspirations: readonly string[];
}): Promise<CollectedFacts> {
  const { userId, timeZone, today, from, aspirations } = input;
  const fromDate = from ? dayToDbDate(from) : undefined;
  const fromInstant = from ? dayBounds(from, timeZone).start : undefined;
  const dayRange = fromDate ? { gte: fromDate } : undefined;
  const onOrBefore = (day: LocalDay) =>
    day <= today && (from === null || day >= from);

  // Tables récentes : lues seulement si le module a déjà servi.
  const used = new Set(
    (
      await prisma.userModule.findMany({
        where: { userId },
        select: { key: true },
      })
    ).map((module) => module.key),
  );
  const instants = fromInstant ? { gte: fromInstant } : { not: null };
  const [moods, gratitudes, breaths, nights, cares, outings] =
    await Promise.all([
      used.has('MENTAL')
        ? prisma.moodLog.findMany({
            where: { userId, date: dayRange },
            select: { date: true },
          })
        : [],
      used.has('MENTAL')
        ? prisma.gratitude.findMany({
            where: { userId, date: dayRange },
            distinct: ['date'],
            select: { date: true },
          })
        : [],
      used.has('MENTAL')
        ? prisma.breathSession.findMany({
            where: { userId, date: dayRange },
            select: { id: true, date: true },
          })
        : [],
      used.has('SLEEP')
        ? prisma.sleepLog.findMany({
            where: { userId, date: dayRange },
            select: { id: true, date: true },
          })
        : [],
      used.has('PETS')
        ? prisma.petCare.findMany({
            where: { pet: { userId }, doneAt: instants },
            select: { id: true, doneAt: true },
          })
        : [],
      used.has('COUPLE')
        ? prisma.coupleWish.findMany({
            where: { userId, kind: 'outing', doneAt: instants },
            select: { id: true, doneAt: true, text: true },
          })
        : [],
    ]);

  const premium = await prisma.premiumAccess.findUnique({
    where: { userId },
    select: { productId: true },
  });
  const plansScope = await mealPlanScope(userId);
  const [
    briefs,
    checkins,
    checks,
    plans,
    tasks,
    readings,
    workouts,
    books,
    envelopes,
    expenses,
    goals,
    trips,
    reviews,
  ] = await Promise.all([
    prisma.brief.findMany({
      where: { userId, readAt: { not: null }, date: dayRange },
      select: { id: true, date: true },
    }),
    prisma.checkin.findMany({
      where: { userId, date: dayRange },
      select: { id: true, date: true },
    }),
    prisma.habitCheck.findMany({
      where: { userId, date: dayRange },
      select: {
        habitId: true,
        date: true,
        habit: { select: { name: true, aspiration: true } },
      },
    }),
    prisma.mealPlan.findMany({
      where: {
        ...plansScope,
        weekStart: fromDate
          ? { gte: dayToDbDate(shiftDay(from!, -6)) }
          : undefined,
      },
      select: { id: true, weekStart: true, meals: true },
    }),
    prisma.item.findMany({
      where: {
        userId,
        type: 'TASK',
        taskStatus: 'DONE',
        completedAt: fromInstant ? { gte: fromInstant } : { not: null },
      },
      select: { id: true, title: true, completedAt: true },
    }),
    prisma.item.findMany({
      where: {
        userId,
        type: 'READING_LOG',
        ...(fromInstant
          ? {
              OR: [
                { date: { gte: fromInstant } },
                { date: null, createdAt: { gte: fromInstant } },
              ],
            }
          : {}),
      },
      select: { id: true, title: true, date: true, createdAt: true },
    }),
    prisma.workout.findMany({
      where: { userId, date: dayRange },
      select: { id: true, date: true, title: true },
    }),
    prisma.userBook.findMany({
      where: {
        userId,
        status: 'READ',
        finishedAt: fromInstant ? { gte: fromInstant } : { not: null },
      },
      select: { id: true, finishedAt: true, book: { select: { title: true } } },
    }),
    prisma.budgetEnvelope.findMany({
      where: { userId, period: 'WEEK' },
      select: { id: true, category: true, amountMinor: true, createdAt: true },
    }),
    prisma.expense.findMany({
      where: {
        userId,
        date: fromDate ? { gte: dayToDbDate(shiftDay(from!, -6)) } : undefined,
      },
      select: { date: true, category: true, kind: true, mainMinor: true },
    }),
    prisma.savingsGoal.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        targetMinor: true,
        deposits: {
          select: { amountMinor: true, date: true },
          orderBy: { date: 'asc' },
        },
      },
    }),
    prisma.trip.findMany({
      where: {
        userId,
        status: 'PLANNED',
        startDate: {
          lte: dayToDbDate(today),
          ...(fromDate ? { gte: fromDate } : {}),
        },
      },
      select: { id: true, destination: true, startDate: true },
    }),
    prisma.weeklyReview.findMany({
      where: {
        userId,
        status: 'DONE',
        completedAt: fromInstant ? { gte: fromInstant } : { not: null },
      },
      select: { id: true, completedAt: true },
    }),
  ]);

  const facts: XpFact[] = [];
  const push = (fact: XpFact) => {
    if (onOrBefore(fact.day)) facts.push(fact);
  };

  for (const brief of briefs)
    push({ source: 'BRIEF_READ', key: brief.id, day: dbDateToDay(brief.date) });
  for (const checkin of checkins)
    push({
      source: 'CHECKIN',
      key: checkin.id,
      day: dbDateToDay(checkin.date),
      aligned: isAligned('CHECKIN', aspirations),
    });
  for (const check of checks) {
    const day = dbDateToDay(check.date);
    push({
      source: 'HABIT',
      key: `${check.habitId}:${day}`,
      day,
      aligned: check.habit.aspiration !== null,
      label: check.habit.name,
    });
  }
  for (const plan of plans) {
    const meals = mealsSchema.safeParse(plan.meals);
    if (!meals.success) continue;
    const start = dbDateToDay(plan.weekStart);
    for (const meal of meals.data)
      if (meal.status === 'COOKED')
        push({
          source: 'MEAL_COOKED',
          key: `${plan.id}:${meal.id}`,
          day: shiftDay(start, meal.day - 1),
          aligned: isAligned('MEAL_COOKED', aspirations),
          label: meal.recipe.title,
        });
  }
  for (const task of tasks)
    if (task.completedAt)
      push({
        source: 'TASK_DONE',
        key: task.id,
        day: localDay(task.completedAt, timeZone),
        aligned: isAligned('TASK_DONE', aspirations),
        label: task.title,
      });
  for (const reading of readings)
    push({
      source: 'READING',
      key: reading.id,
      day: localDay(reading.date ?? reading.createdAt, timeZone),
      aligned: isAligned('READING', aspirations),
      label: reading.title,
    });
  for (const workout of workouts)
    push({
      source: 'WORKOUT',
      key: workout.id,
      day: dbDateToDay(workout.date),
      aligned: isAligned('WORKOUT', aspirations),
      label: workout.title,
    });
  for (const book of books)
    if (book.finishedAt)
      push({
        source: 'BOOK_FINISHED',
        key: book.id,
        day: localDay(book.finishedAt, timeZone),
        label: book.book.title,
      });

  for (const { date } of moods) {
    const day = dbDateToDay(date);
    push({
      source: 'MENTAL',
      key: `mood:${day}`,
      day,
      aligned: isAligned('MENTAL', aspirations),
    });
  }
  for (const { date } of gratitudes) {
    const day = dbDateToDay(date);
    push({
      source: 'MENTAL',
      key: `thanks:${day}`,
      day,
      aligned: isAligned('MENTAL', aspirations),
    });
  }
  for (const breath of breaths)
    push({
      source: 'MENTAL',
      key: breath.id,
      day: dbDateToDay(breath.date),
      aligned: isAligned('MENTAL', aspirations),
    });
  for (const night of nights)
    push({
      source: 'SLEEP',
      key: night.id,
      day: dbDateToDay(night.date),
      aligned: isAligned('SLEEP', aspirations),
    });
  for (const care of cares)
    if (care.doneAt)
      push({
        source: 'PETS',
        key: care.id,
        day: localDay(care.doneAt, timeZone),
      });
  for (const outing of outings)
    if (outing.doneAt)
      push({
        source: 'COUPLE',
        key: outing.id,
        day: localDay(outing.doneAt, timeZone),
        aligned: isAligned('COUPLE', aspirations),
        label: outing.text,
      });

  const expenseDays: ExpenseDay[] = expenses.map((e) => ({
    day: dbDateToDay(e.date),
    category: e.category,
    signed: e.kind === 'REFUND' ? -e.mainMinor : e.mainMinor,
  }));

  // Enveloppes de la semaine respectées : une récompense par semaine complète (toutes tenues).
  if (envelopes.length > 0) {
    const firstWeek = weekStart(
      envelopes.map((e) => localDay(e.createdAt, timeZone)).sort()[0],
    );
    const lastWeek = shiftDay(weekStart(today), -7);
    for (let start = firstWeek; start <= lastWeek; start = shiftDay(start, 7)) {
      const end = shiftDay(start, 6);
      const live = envelopes.filter(
        (e) => localDay(e.createdAt, timeZone) <= start,
      );
      if (live.length === 0) continue;
      const kept = live.every((envelope) => {
        const spent = expenseDays
          .filter(
            (e) =>
              e.day >= start &&
              e.day <= end &&
              (!envelope.category || e.category === envelope.category),
          )
          .reduce((sum, e) => sum + e.signed, 0);
        return spent <= envelope.amountMinor;
      });
      if (kept)
        push({ source: 'ENVELOPE_WEEK', key: `week:${start}`, day: end });
    }
  }

  // Objectif d'épargne atteint : le jour du versement qui fait passer la barre.
  for (const goal of goals) {
    let total = 0;
    for (const deposit of goal.deposits) {
      total += deposit.amountMinor;
      if (total >= goal.targetMinor) {
        push({
          source: 'SAVINGS_GOAL',
          key: goal.id,
          day: dbDateToDay(deposit.date),
          label: goal.name,
        });
        break;
      }
    }
  }

  // Voyage organisé avec FLUID : au départ.
  for (const trip of trips)
    if (trip.startDate)
      push({
        source: 'TRIP',
        key: trip.id,
        day: dbDateToDay(trip.startDate),
        label: trip.destination,
      });

  // Premium : dès qu'un abonnement a existé (même échu depuis), une seule fois. Daté du jour où
  // on le voit : une fois le gain posé, sa clé suffit à le garder.
  if (premium?.productId)
    push({ source: 'PREMIUM', key: 'premium', day: today });

  // Revue de la semaine terminée : le jour où elle a été faite.
  for (const review of reviews)
    if (review.completedAt)
      push({
        source: 'REVIEW',
        key: review.id,
        day: localDay(review.completedAt, timeZone),
      });

  return { facts, expenses: expenseDays };
}
