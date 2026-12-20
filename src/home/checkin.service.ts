import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  HABIT_OUTCOMES,
  MOODS,
  READING_ANSWERS,
  TASK_OUTCOMES,
} from '../daily/checkin.js';
import { getUserClock } from '../daily/clock.js';
import { dayToDbDate } from '../daily/day.js';
import { postponedDate } from '../daily/tasks.js';
import { lockFor } from '../common/lock.js';
import { updateMeals } from '../modules/food/service.js';
import { logReadingSession } from '../modules/reading/dump/execute.js';
import { checkHabitOn } from '../modules/routines/service.js';
import { saveWorkout } from '../modules/sport/service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Check-in du soir (miroir de fluid-web/src/lib/actions/checkin.ts). */
export const checkinSchema = z.strictObject({
  /** Clé de puce, ou un mot libre. */
  mood: z.union([z.enum(MOODS), z.string().trim().min(1).max(40)]),
  energy: z.number().int().min(1).max(5).nullable(),
  reading: z
    .strictObject({
      bookId: z.string().min(1).max(64),
      answer: z.enum(READING_ANSWERS),
      pages: z.number().int().positive().max(2000).nullable(),
    })
    .nullable(),
  tasks: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(64),
        outcome: z.enum(TASK_OUTCOMES),
      }),
    )
    .max(50),
  habits: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(64),
        outcome: z.enum(HABIT_OUTCOMES),
      }),
    )
    .max(50)
    .default([]),
  meal: z
    .strictObject({
      mealId: z.string().min(1).max(40),
      status: z.enum(['COOKED', 'OTHER', 'OUT']),
    })
    .nullable()
    .default(null),
  workout: z
    .strictObject({
      sessionId: z.string().min(1).max(40),
      title: z.string().max(120),
      done: z.boolean(),
    })
    .nullable()
    .default(null),
});
export type CheckinInput = z.output<typeof checkinSchema>;

const taskDataSchema = z.object({ time: z.string().nullish() }).catch({});

/** Ce qu'un premier check-in du jour a déjà enregistré. */
const previousSchema = z
  .object({
    reading: z.object({ answer: z.string() }).nullish(),
    workout: z.object({ done: z.boolean() }).nullish(),
  })
  .catch({});

@Injectable()
export class CheckinService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Enregistre le check-in du jour local (refaire le check-in le remplace) : lecture, tâches,
   * habitudes, séance, repas. Le texte libre part ensuite dans le dump, côté app.
   */
  async complete(
    userId: string,
    input: CheckinInput,
  ): Promise<{ checkinId: string }> {
    const { mood, energy, reading, tasks, habits, workout, meal } = input;
    if (meal)
      await updateMeals(userId, (meals) =>
        meals.map((m) =>
          m.id === meal.mealId ? { ...m, status: meal.status } : m,
        ),
      );
    const clock = await getUserClock(userId);
    const now = new Date();

    const [book, ownedTasks] = await Promise.all([
      reading && reading.answer !== 'no'
        ? this.prisma.userBook.findUnique({
            where: { userId_bookId: { userId, bookId: reading.bookId } },
            select: { book: { select: { id: true, title: true } } },
          })
        : null,
      this.prisma.item.findMany({
        where: {
          id: { in: tasks.map((task) => task.id) },
          userId,
          type: 'TASK',
        },
        select: { id: true, data: true },
      }),
    ]);
    const owned = new Map(ownedTasks.map((task) => [task.id, task]));
    const outcomes = tasks.filter((task) => owned.has(task.id));
    const postponed = outcomes
      .filter((task) => task.outcome === 'postpone')
      .map((task) => task.id);

    const checkin = await this.prisma.$transaction(async (tx) => {
      // Refaire le check-in (double tap, renvoi après une coupure) ne compte rien deux fois.
      await lockFor(tx, 'checkin', userId);
      const before = previousSchema.parse(
        (
          await tx.checkin.findUnique({
            where: {
              userId_date: { userId, date: dayToDbDate(clock.today) },
            },
            select: { answers: true },
          })
        )?.answers ?? {},
      );
      const alreadyRead = before.reading && before.reading.answer !== 'no';
      if (reading && book && !alreadyRead) {
        await logReadingSession(
          tx,
          {
            userId,
            locale: clock.locale,
            timeZone: clock.timeZone,
            dumpId: null,
            now,
          },
          {
            bookId: book.book.id,
            title: book.book.title,
            pages: reading.pages,
            date: clock.today,
          },
        );
      }
      for (const task of outcomes) {
        if (task.outcome === 'postpone') {
          const time =
            taskDataSchema.parse(owned.get(task.id)?.data).time ?? null;
          await tx.item.update({
            where: { id: task.id },
            data: {
              date: postponedDate(time, clock.today, clock.timeZone),
              taskStatus: 'TODO',
              completedAt: null,
            },
          });
        } else {
          await tx.item.update({
            where: { id: task.id },
            data: {
              taskStatus: task.outcome === 'done' ? 'DONE' : 'SKIPPED',
              completedAt: task.outcome === 'done' ? now : null,
            },
          });
        }
      }
      // Habitudes faites (« pas aujourd'hui » : rien à enregistrer).
      for (const habit of habits)
        if (habit.outcome === 'done')
          await checkHabitOn(userId, habit.id, clock.today, 'CHECKIN', tx);
      if (workout?.done && !before.workout?.done) {
        await saveWorkout(
          userId,
          {
            date: clock.today,
            title: workout.title,
            planSessionId: workout.sessionId,
            durationMin: null,
            distanceKm: null,
            light: false,
            notes: null,
            source: 'CHECKIN',
            sets: [],
          },
          tx,
        );
      }
      const answers = {
        reading,
        tasks: outcomes,
        postponed,
        habits,
        workout,
        meal,
      };
      return tx.checkin.upsert({
        where: { userId_date: { userId, date: dayToDbDate(clock.today) } },
        create: {
          userId,
          date: dayToDbDate(clock.today),
          mood,
          energy,
          answers,
        },
        update: { mood, energy, answers, completedAt: now },
        select: { id: true },
      });
    });
    return { checkinId: checkin.id };
  }

  /** Le texte libre du check-in a été envoyé dans le dump : on garde le lien. */
  async linkDump(
    userId: string,
    checkinId: string,
    dumpId: string,
  ): Promise<boolean> {
    const dump = await this.prisma.dump.findFirst({
      where: { id: dumpId, userId },
      select: { id: true },
    });
    if (!dump) return false;
    const { count } = await this.prisma.checkin.updateMany({
      where: { id: checkinId, userId },
      data: { dumpId: dump.id },
    });
    return count === 1;
  }
}
