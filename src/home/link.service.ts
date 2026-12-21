import { Injectable } from '@nestjs/common';

import { errorName } from '../common/error-name.js';
import { lockFor } from '../common/lock.js';
import { getUserClock, type UserClock } from '../daily/clock.js';
import {
  dayBounds,
  dayToDbDate,
  dbDateToDay,
  type LocalDay,
} from '../daily/day.js';
import { getDates } from '../modules/couple/service.js';
import {
  getActiveMealPlan,
  getFoodSettings,
  updateMeals,
} from '../modules/food/service.js';
import { moduleSettings } from '../modules/owner.js';
import { pauseForTrip } from '../modules/routines/service.js';
import { isoWeekday, weekStart } from '../modules/routines/streak.js';
import { shorten } from '../modules/sport/progression.js';
import { getWeek } from '../modules/sport/service.js';
import { PrismaService } from '../prisma/prisma.service.js';

import { answerId, pickLink, type DayLink, type LinkFacts } from './link.js';
import { openModules } from '../premium/access.js';

const TASK = {
  fr: { gift: 'Cadeau : {gift}', find: 'Trouver un cadeau : {title}' },
  en: { gift: 'Gift: {gift}', find: 'Find a gift: {title}' },
} as const;

/** Proposition du jour : calculée à chaque lecture, seule la réponse est gardée. */
@Injectable()
export class LinkService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ne prive jamais l'accueil : en cas d'erreur, pas de proposition. */
  async today(clock: UserClock): Promise<(DayLink & { id: string }) | null> {
    try {
      const link = await this.find(clock);
      return link ? { ...link, id: answerId(link) } : null;
    } catch (error) {
      console.error('[link]', errorName(error));
      return null;
    }
  }

  /** Applique la proposition affichée, ou l'écarte. Faux : elle n'est plus d'actualité. */
  async answer(userId: string, id: string, accepted: boolean) {
    const clock = await getUserClock(userId);
    const link = await this.find(clock);
    if (!link || answerId(link) !== id) return false;
    const { kind, key } = link;
    return this.prisma.$transaction(
      async (tx) => {
        await lockFor(tx, 'link', userId);
        const already = await tx.linkAnswer.findUnique({
          where: { userId_kind_key: { userId, kind, key } },
          select: { id: true },
        });
        if (already) return true;
        await tx.linkAnswer.create({
          data: { userId, kind, key, accepted, date: dayToDbDate(clock.today) },
        });
        if (!accepted) return true;
        // SLEEP : la réponse suffit, la séance du jour la lit.
        if (link.kind === 'TRIP')
          await pauseForTrip(
            userId,
            { id: link.tripId, from: link.from, to: link.to },
            tx,
          );
        if (link.kind === 'OUTING')
          await updateMeals(
            userId,
            (meals) =>
              meals.map((m) =>
                m.id === link.mealId ? { ...m, status: 'OUT' as const } : m,
              ),
            await getFoodSettings(userId, tx),
            tx,
          );
        if (link.kind === 'GIFT') {
          const t = TASK[clock.locale];
          await tx.item.create({
            data: {
              userId,
              type: 'TASK',
              module: 'COUPLE',
              title: link.gift
                ? t.gift.replace('{gift}', () => link.gift!)
                : t.find.replace('{title}', () => link.title),
              data: {},
              date: dayBounds(clock.today, clock.timeZone).start,
              taskStatus: 'TODO',
            },
          });
        }
        return true;
      },
      { timeout: 15_000 },
    );
  }

  private async find(clock: UserClock): Promise<DayLink | null> {
    const { userId, today } = clock;
    const [answers, modules] = await Promise.all([
      this.prisma.linkAnswer.findMany({
        where: { userId },
        select: { kind: true, key: true, date: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      openModules(
        userId,
        this.prisma.userModule.findMany({
          where: { userId, enabled: true },
          select: { key: true },
        }),
      ),
    ]);
    if (answers.some((a) => dbDateToDay(a.date) === today)) return null;
    const on = new Set<string>(modules.map((m) => m.key));
    return pickLink(
      await this.facts(userId, today, on),
      new Set(answers.map(answerId)),
    );
  }

  private async facts(
    userId: string,
    today: LocalDay,
    on: ReadonlySet<string>,
  ): Promise<LinkFacts> {
    const date = dayToDbDate(today);
    const couple = on.has('COUPLE');
    const sleep = on.has('SLEEP') && on.has('SPORT');
    const travel = on.has('TRAVEL') && on.has('ROUTINES');
    const [night, goal, sport, outing, plan, trips, activeHabits, dates, gift] =
      await Promise.all([
        sleep
          ? this.prisma.sleepLog.findUnique({
              where: { userId_date: { userId, date } },
              select: { durationMin: true, quality: true },
            })
          : null,
        sleep ? moduleSettings(userId, 'SLEEP') : null,
        sleep ? getWeek(userId, today) : null,
        couple && on.has('FOOD')
          ? this.prisma.coupleWish.findFirst({
              where: { userId, kind: 'outing', plannedOn: date, doneAt: null },
              select: { id: true, text: true },
            })
          : null,
        couple && on.has('FOOD') ? getActiveMealPlan(userId) : null,
        travel
          ? this.prisma.trip.findMany({
              where: {
                userId,
                status: 'PLANNED',
                startDate: { not: null },
                endDate: { gt: date },
              },
              orderBy: { startDate: 'asc' },
              take: 10,
              select: { id: true, title: true, startDate: true, endDate: true },
            })
          : [],
        travel
          ? this.prisma.habit.count({ where: { userId, status: 'ACTIVE' } })
          : 0,
        couple ? getDates(userId, today) : [],
        couple
          ? this.prisma.coupleWish.findFirst({
              where: { userId, kind: 'gift', doneAt: null },
              orderBy: { createdAt: 'desc' },
              select: { text: true },
            })
          : null,
      ]);
    const session = sport?.doneToday ? null : sport?.week.today?.session;
    const yesterday = session
      ? await this.prisma.checkin.findUnique({
          where: {
            userId_date: {
              userId,
              date: new Date(date.getTime() - 86_400_000),
            },
          },
          select: { energy: true },
        })
      : null;
    const dinner =
      plan && plan.weekStart === weekStart(today)
        ? plan.meals.find(
            (m) =>
              m.day === isoWeekday(today) &&
              m.slot === 'DINNER' &&
              m.status === 'PLANNED',
          )
        : undefined;
    return {
      today,
      night,
      sleepGoalMin: typeof goal?.hours === 'number' ? goal.hours * 60 : 8 * 60,
      session: session
        ? {
            durationMin: session.durationMin,
            shorterMin: shorten(session).durationMin,
            // Énergie basse hier : la séance est déjà allégée d'elle-même.
            light: !session.custom && (yesterday?.energy ?? 5) <= 2,
          }
        : null,
      outing,
      dinner: dinner ? { id: dinner.id, title: dinner.recipe.title } : null,
      trips: trips.flatMap((t) =>
        t.startDate && t.endDate
          ? [
              {
                id: t.id,
                title: t.title,
                from: dbDateToDay(t.startDate),
                to: dbDateToDay(t.endDate),
              },
            ]
          : [],
      ),
      activeHabits,
      dates,
      gift: gift?.text ?? null,
    };
  }
}
