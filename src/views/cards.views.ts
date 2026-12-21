import { errorName } from '../common/error-name.js';
import { Controller, Get } from '@nestjs/common';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock, type UserClock } from '../daily/clock.js';
import type { ModuleKey } from '../modules/keys.js';
import { getCouple } from '../modules/couple/service.js';
import { getMental } from '../modules/mental/service.js';
import { getPets } from '../modules/pets/service.js';
import { getSleep } from '../modules/sleep/service.js';
import { savingsProgress } from '../modules/budget/savings.js';
import { getWeekEnvelope } from '../modules/budget/service.js';
import { getFoodOverview } from '../modules/food/service.js';
import { getHomeCardData } from '../modules/reading/queries.js';
import { getHabitViews } from '../modules/routines/service.js';
import { getWeek } from '../modules/sport/service.js';
import { daysUntil } from '../modules/travel/status.js';
import { getTrips, nextTrip } from '../modules/travel/service.js';
import { prisma } from '../prisma/client.js';
import { openModules } from '../premium/access.js';

/**
 * Données des cartes de modules (accueil et onglet Modules), sans texte : l'app les formule.
 * Miroir des `components/home-card.tsx` de fluid-web.
 */
const CARDS: Record<
  ModuleKey,
  (userId: string, clock: UserClock) => Promise<Record<string, unknown>>
> = {
  async ROUTINES(userId, clock) {
    const habits = (
      await getHabitViews(userId, clock.today, clock.timeZone, {
        calendarDays: 1,
      })
    ).filter((habit) => habit.status === 'ACTIVE');
    const due = habits.filter((habit) => habit.dueToday);
    const best = [...habits].sort(
      (a, b) => b.streak.current - a.streak.current,
    )[0];
    return {
      habits: habits.length,
      due: due.length,
      done: due.filter((habit) => habit.doneToday).length,
      best:
        best && best.streak.current > 0
          ? {
              name: best.name,
              count: best.streak.current,
              unit: best.streak.unit,
            }
          : null,
    };
  },
  async READING(userId) {
    const data = await getHomeCardData(userId);
    return {
      current: data.current
        ? {
            title: data.current.title,
            author: data.current.author,
            eveningsLeft: data.current.eveningsLeft,
            progress: data.current.progress,
          }
        : null,
      reco: data.nextReco
        ? { title: data.nextReco.book.title, author: data.nextReco.book.author }
        : null,
    };
  },
  async BUDGET(userId, clock) {
    const [week, goal] = await Promise.all([
      getWeekEnvelope(userId, clock.today),
      prisma.savingsGoal.findFirst({
        where: { userId, archived: false, targetMinor: { gt: 0 } },
        orderBy: { createdAt: 'asc' },
        select: {
          name: true,
          targetMinor: true,
          deposits: { select: { amountMinor: true } },
        },
      }),
    ]);
    const progress = goal
      ? savingsProgress(
          goal.deposits.reduce((s, d) => s + d.amountMinor, 0),
          goal.targetMinor,
          null,
          clock.today,
        )
      : null;
    return {
      currency: week.mainCurrency,
      spent: week.spent,
      envelope: week.envelope
        ? { amount: week.envelope.amount, ratio: week.envelope.ratio }
        : null,
      goal:
        goal && progress
          ? { name: goal.name, percent: Math.round(progress.ratio * 100) }
          : null,
    };
  },
  async SPORT(userId, clock) {
    const { plan, week, doneToday } = await getWeek(userId, clock.today);
    const today = doneToday ? null : week.today?.session;
    return {
      hasPlan: plan !== null,
      today: today
        ? { title: today.title, durationMin: today.durationMin }
        : null,
      todayDone:
        doneToday !== null ||
        week.days.find((d) => d.day === clock.today)?.status === 'done',
      done: week.done,
      planned: week.planned,
    };
  },
  async FOOD(_userId, clock) {
    const overview = await getFoodOverview(clock);
    return {
      hasPlan: overview.plan !== null,
      tonight: overview.tonight
        ? {
            title: overview.tonight.recipe.title,
            minutes: overview.tonight.recipe.minutes,
          }
        : null,
      toBuy: overview.toBuy,
    };
  },
  async TRAVEL(userId, clock) {
    const trips = await getTrips(userId, clock.today);
    const trip = nextTrip(trips);
    return {
      ideas: trips.filter((x) => x.phase === 'IDEA').length,
      trip: trip
        ? {
            id: trip.id,
            title: trip.title,
            ongoing: trip.phase === 'ONGOING',
            countdown: daysUntil(trip.startDate ?? clock.today, clock.today),
            preparation: Math.round(trip.preparation * 100),
          }
        : null,
    };
  },
  async MENTAL(_userId, clock) {
    const m = await getMental(clock);
    return {
      mood: m.mood,
      busy: m.busy,
      breathed: m.breathedToday,
      gratitudes: m.gratitudes.length,
    };
  },
  async SLEEP(_userId, clock) {
    const s = await getSleep(clock);
    return {
      last: s.last
        ? { durationMin: s.last.durationMin, quality: s.last.quality }
        : null,
      averageMin: s.averageMin,
      goalMin: s.goalMin,
    };
  },
  async PETS(userId, clock) {
    const pets = await getPets(userId, clock.today);
    const next = pets
      .flatMap((pet) =>
        pet.upcoming.map((care) => ({ ...care, pet: pet.name })),
      )
      .sort((a, b) => a.inDays - b.inDays)[0];
    return {
      names: pets.map((pet) => pet.name),
      mealsLeft: pets.reduce((n, p) => n + p.mealsPerDay - p.fed.length, 0),
      next: next
        ? {
            pet: next.pet,
            kind: next.kind,
            title: next.title,
            inDays: next.inDays,
          }
        : null,
    };
  },
  async COUPLE(userId, clock) {
    const c = await getCouple(userId, clock.today);
    const date = c.dates[0];
    const outing = c.planned[0];
    return {
      partner: c.partner,
      date: date ? { title: date.title, inDays: date.inDays } : null,
      outing: outing ? { text: outing.text, inDays: outing.inDays } : null,
      wishes: c.outings.length + c.gifts.length,
    };
  },
};

@Controller('views/cards')
export class CardsViews {
  /** Une carte par module actif, dans l'ordre choisi par l'utilisateur. */
  @Get()
  async cards(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const modules = await openModules(
      userId,
      prisma.userModule.findMany({
        where: { userId, enabled: true },
        orderBy: [{ position: 'asc' }, { key: 'asc' }],
        select: { key: true },
      }),
    );
    const cards = await Promise.all(
      modules.map(async ({ key }) => {
        try {
          return { key, data: await CARDS[key as ModuleKey](userId, clock) };
        } catch (error) {
          // Une carte en échec ne doit pas priver l'utilisateur des autres.
          console.error('[cards]', key, errorName(error));
          return { key, data: null };
        }
      }),
    );
    return { cards };
  }
}
