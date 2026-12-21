import { Controller, Get } from '@nestjs/common';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { getUserClock } from '../daily/clock.js';
import { dayToDbDate, shiftDay } from '../daily/day.js';
import { getDayTasks } from '../daily/tasks.server.js';
import { tonightMeal } from '../modules/food/plan.js';
import { getActiveMealPlan } from '../modules/food/service.js';
import { getHabitViews } from '../modules/routines/service.js';
import {
  isoWeekday,
  isScheduledOn,
  weekStart,
} from '../modules/routines/streak.js';
import { getWeek } from '../modules/sport/service.js';
import { buildWeek } from '../modules/sport/week.js';
import { getDates } from '../modules/couple/service.js';
import { getDueCares } from '../modules/pets/service.js';
import { getTrips } from '../modules/travel/service.js';
import { prisma } from '../prisma/client.js';
import { syncProgress } from '../progress/service.js';
import { openModules } from '../premium/access.js';

const DAYS = 7;
/** Voyages gardés en avance : leur rappel reste utile même sans rouvrir l'app. */
const TRIP_DAYS = 60;

/**
 * De quoi programmer les notifications de l'app pour les 7 prochains jours (sur le téléphone).
 * Jamais de montant, de titre de tâche ni de nom d'habitude : ça s'affiche écran verrouillé.
 */
@Controller('views/reminders')
export class RemindersViews {
  @Get()
  async page(@CurrentUserId() userId: string) {
    const clock = await getUserClock(userId);
    const { today, timeZone } = clock;
    const modules = new Set(
      (
        await openModules(
          userId,
          prisma.userModule.findMany({
            where: { userId, enabled: true },
            select: { key: true },
          }),
        )
      ).map((module) => module.key),
    );
    const list = Array.from({ length: DAYS }, (_, i) => shiftDay(today, i));
    const [
      checkin,
      habits,
      sport,
      meals,
      trips,
      cares,
      dates,
      progress,
      tasks,
    ] = await Promise.all([
      prisma.checkin.findUnique({
        where: { userId_date: { userId, date: dayToDbDate(today) } },
        select: { id: true },
      }),
      modules.has('ROUTINES')
        ? getHabitViews(userId, today, timeZone, { calendarDays: 1 })
        : [],
      modules.has('SPORT') ? getWeek(userId, today) : null,
      modules.has('FOOD') ? getActiveMealPlan(userId) : null,
      modules.has('TRAVEL') ? getTrips(userId, today) : [],
      modules.has('PETS') ? getDueCares(userId, today, DAYS) : [],
      modules.has('COUPLE') ? getDates(userId, today) : [],
      syncProgress(userId),
      Promise.all(list.map((day) => getDayTasks(userId, day, timeZone))),
    ]);

    // La semaine en cours tient compte des séances faites ou décalées ; la suivante est la semaine type.
    const nextWeek = buildWeek(
      sport?.plan?.sessions ?? [],
      [],
      shiftDay(weekStart(today), 7),
    );
    const sportDays = new Map(
      [...(sport?.week.days ?? []), ...nextWeek.days].map((d) => [d.day, d]),
    );

    return {
      today,
      briefTime: clock.briefTime,
      checkinTime: clock.checkinTime,
      checkinDone: checkin !== null,
      streak: {
        days: progress.streak.current,
        todayActive: progress.streak.todayActive,
        jokersLeft: progress.streak.jokersLeft,
      },
      days: list.map((day, index) => {
        const entry = sportDays.get(day);
        const workout =
          entry?.session &&
          // Une séance déjà faite aujourd'hui suffit, même s'il en reste à rattraper.
          !(day === today && sport?.doneToday) &&
          (entry.status === 'today' || entry.status === 'upcoming')
            ? entry.session
            : null;
        const dinner =
          meals && meals.weekStart === weekStart(day)
            ? tonightMeal(meals.meals, isoWeekday(day))
            : null;
        return {
          day,
          // Un simple « il y a un soin » : ni l'animal ni la raison sur l'écran verrouillé.
          care: cares.some((care) => care.day === day),
          /** Date importante dans 3 jours, ou ce jour-là. */
          coupleDate: dates.some((date) => date.next === day)
            ? 'today'
            : dates.some((date) => date.next === shiftDay(day, 3))
              ? 'soon'
              : null,
          tasks: tasks[index].filter((task) => task.status === 'TODO').length,
          habits: habits.filter((habit) =>
            index === 0
              ? habit.dueToday && !habit.doneToday
              : // « X fois par semaine » : pas de jour fixe, on ne l'annonce pas d'avance.
                habit.status === 'ACTIVE' &&
                habit.frequency !== 'WEEKLY' &&
                isScheduledOn(habit, day),
          ).length,
          workout: workout
            ? {
                title: workout.title,
                moment: workout.moment,
                durationMin: workout.durationMin,
              }
            : null,
          dinner:
            dinner?.status === 'PLANNED' && dinner.slot === 'DINNER'
              ? dinner.recipe.title
              : null,
        };
      }),
      trips: trips.flatMap((trip) =>
        trip.phase === 'UPCOMING' &&
        trip.startDate &&
        trip.startDate <= shiftDay(today, TRIP_DAYS)
          ? [
              {
                id: trip.id,
                title: trip.destination || trip.title,
                startDate: trip.startDate,
                toPack: trip.packing.filter((item) => !item.checked).length,
              },
            ]
          : [],
      ),
    };
  }
}
