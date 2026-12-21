import { Injectable } from '@nestjs/common';

import { formatIcu } from '../common/icu.js';
import {
  briefSegments,
  splitSentences,
  type BriefSegment,
} from '../daily/brief-text.js';
import { getOrCreateBrief, markBriefRead } from '../daily/brief.server.js';
import { getCheckinData } from '../daily/checkin.server.js';
import { getUserClock } from '../daily/clock.js';
import { isAfterLocalTime } from '../daily/day.js';
import type { BriefFacts } from '../daily/facts-schema.js';
import {
  getDayTasks,
  getOverdueTasks,
  postponeOwnedTask,
} from '../daily/tasks.server.js';
import {
  getHabitViews,
  checkHabitOn,
  uncheckHabitOn,
} from '../modules/routines/service.js';
import { getWeek } from '../modules/sport/service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LinkService } from './link.service.js';
import { pendingReviewWeek } from '../review/service.js';
import { openModules } from '../premium/access.js';

/**
 * Accueil (miroir de fluid-web/src/app/(app)/page.tsx) : le programme du jour (rapide, sans IA)
 * et le brief (rédigé par l'IA une fois par jour, chargé à part).
 */

/** Texte de secours sans IA (messages daily.brief.fallback de fluid-web). */
const FALLBACK = {
  fr: {
    tasks:
      "{count, plural, =0 {Rien de prévu aujourd'hui : la journée est à toi.} one {Une chose au programme aujourd'hui.} other {# choses au programme aujourd'hui.}}",
    overdue:
      '{count, plural, one {Une tâche attend depuis quelques jours.} other {# tâches attendent depuis quelques jours.}}',
    reading: "« {book} » t'attend, tu en es à {percent} %.",
    calm: 'Une journée à ton rythme.',
  },
  en: {
    tasks:
      '{count, plural, =0 {Nothing planned today: the day is yours.} one {One thing on the agenda today.} other {# things on the agenda today.}}',
    overdue:
      '{count, plural, one {One task has been waiting for a few days.} other {# tasks have been waiting for a few days.}}',
    reading: '“{book}” is waiting for you, you are at {percent}%.',
    calm: 'A day at your own pace.',
  },
} as const;

function fallbackText(facts: BriefFacts, locale: 'fr' | 'en'): string {
  const t = FALLBACK[locale];
  const todo = facts.tasks.filter((task) => !task.done).length;
  const parts =
    facts.tasks.length > 0 ? [formatIcu(t.tasks, { count: todo }, locale)] : [];
  if (facts.overdue.length > 0)
    parts.push(formatIcu(t.overdue, { count: facts.overdue.length }, locale));
  const reading = facts.modules.find(
    (section) => section.module === 'READING',
  )?.facts;
  if (
    reading &&
    typeof reading.currentBook === 'string' &&
    typeof reading.progressPercent === 'number'
  )
    parts.push(
      formatIcu(
        t.reading,
        { book: reading.currentBook, percent: reading.progressPercent },
        locale,
      ),
    );
  return parts.length > 0 ? parts.join(' ') : t.calm;
}

export type BriefPayload = {
  id: string | null;
  read: boolean;
  /** Aucune tâche prévue : pastille « Journée libre ». */
  freeDay: boolean;
  /** Phrases découpées en segments (mots importants en gras) ; la première sert de titre. */
  sentences: BriefSegment[][];
};

@Injectable()
export class HomeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly links: LinkService,
  ) {}

  async today(userId: string) {
    const clock = await getUserClock(userId);
    const [modules, tasks, overdue, checkin, reviewWeek] = await Promise.all([
      openModules(
        userId,
        this.prisma.userModule.findMany({
          where: { userId, enabled: true },
          select: { key: true },
          orderBy: [{ position: 'asc' }, { key: 'asc' }],
        }),
      ),
      getDayTasks(userId, clock.today, clock.timeZone),
      getOverdueTasks(userId, clock.today, clock.timeZone, 3),
      getCheckinData(clock),
      pendingReviewWeek(userId),
    ]);
    const enabled = modules.map((module) => module.key);
    const [habitViews, sport, link] = await Promise.all([
      enabled.includes('ROUTINES')
        ? getHabitViews(userId, clock.today, clock.timeZone, {
            calendarDays: 1,
          })
        : null,
      enabled.includes('SPORT') ? getWeek(userId, clock.today) : null,
      this.links.today(clock),
    ]);
    const habits = (habitViews ?? [])
      .filter((habit) => habit.dueToday)
      .map((habit) => ({
        id: habit.id,
        name: habit.name,
        moment: habit.moment,
        done: habit.doneToday,
      }));
    // Faite : elle reste affichée, cochée (même un rattrapage, qui n'est pas prévu ce jour).
    const session = sport?.doneToday ?? sport?.week.today?.session;
    const workout = session
      ? {
          id: session.id,
          title: session.title,
          moment: session.moment,
          durationMin: session.durationMin,
          done: sport?.doneToday != null,
        }
      : null;
    return {
      today: clock.today,
      firstName: clock.firstName,
      modules: enabled,
      // Le soir (après l'heure choisie), tant que le check-in n'est pas fait.
      showCheckin:
        !checkin.done &&
        isAfterLocalTime(new Date(), clock.timeZone, clock.checkinTime),
      checkin,
      /** Bilan de la semaine à faire (dimanche soir → lundi soir), sinon null. */
      reviewWeek,
      tasks: tasks.filter((task) => task.status !== 'SKIPPED'),
      overdue,
      habits,
      workout,
      /** Proposition du jour entre deux modules (une au plus), sinon null. */
      link,
    };
  }

  async brief(userId: string): Promise<BriefPayload> {
    const clock = await getUserClock(userId);
    const brief = await getOrCreateBrief(clock);
    const text = brief.content?.text ?? fallbackText(brief.facts, clock.locale);
    return {
      id: brief.id,
      read: brief.readAt !== null,
      freeDay: brief.facts.tasks.length === 0,
      sentences: splitSentences(text).map((sentence) =>
        briefSegments(sentence, brief.facts),
      ),
    };
  }

  markBriefRead(userId: string, briefId: string) {
    return markBriefRead(userId, briefId);
  }

  async setTaskStatus(
    userId: string,
    id: string,
    status: 'TODO' | 'DONE' | 'SKIPPED',
  ): Promise<boolean> {
    const { count } = await this.prisma.item.updateMany({
      where: { id, userId, type: 'TASK' },
      data: {
        taskStatus: status,
        completedAt: status === 'DONE' ? new Date() : null,
      },
    });
    return count === 1;
  }

  postponeTask(userId: string, id: string): Promise<boolean> {
    return postponeOwnedTask(userId, id);
  }

  async toggleHabit(
    userId: string,
    habitId: string,
    done: boolean,
  ): Promise<boolean> {
    const clock = await getUserClock(userId);
    if (done) return checkHabitOn(userId, habitId, clock.today, 'TAP');
    await uncheckHabitOn(userId, habitId, clock.today);
    return true;
  }
}
