import { dbDateToDay, daysBetween, type LocalDay } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import { getDuo } from '../food/household.js';
import { getInvite } from '../food/share.js';
import { moduleSettings } from '../owner.js';

import { countdown } from './dates.js';

/** Dates importantes, la plus proche d'abord (une date passée qui ne revient pas disparaît). */
export async function getDates(userId: string, today: LocalDay) {
  const rows = await prisma.importantDate.findMany({
    where: { userId },
    take: 60,
    select: { id: true, title: true, kind: true, date: true, yearly: true },
  });
  return rows
    .flatMap((row) => {
      const day = dbDateToDay(row.date);
      const when = countdown(day, row.yearly, today);
      return when ? [{ ...row, date: day, ...when }] : [];
    })
    .sort((a, b) => a.inDays - b.inDays);
}

export async function getWishes(userId: string, today: LocalDay) {
  const rows = await prisma.coupleWish.findMany({
    where: { userId },
    orderBy: [
      { doneAt: { sort: 'desc', nulls: 'first' } },
      { createdAt: 'desc' },
    ],
    take: 120,
  });
  return rows.map((wish) => {
    const plannedOn = wish.plannedOn ? dbDateToDay(wish.plannedOn) : null;
    return {
      id: wish.id,
      text: wish.text,
      detail: wish.detail,
      kind: wish.kind,
      plannedOn,
      inDays: plannedOn ? daysBetween(today, plannedOn) : null,
      done: wish.doneAt !== null,
    };
  });
}

export async function getCouple(userId: string, today: LocalDay) {
  const [settings, dates, wishes, duo, invite] = await Promise.all([
    moduleSettings(userId, 'COUPLE'),
    getDates(userId, today),
    getWishes(userId, today),
    getDuo(userId),
    getInvite(userId),
  ]);
  const open = wishes.filter((w) => !w.done);
  return {
    today,
    partner:
      typeof settings.partner === 'string' && settings.partner.trim()
        ? settings.partner.trim()
        : (duo?.partnerName ?? null),
    /** Courses et repas à deux : partage en cours, sinon l'invitation envoyée. */
    shared: duo !== null,
    invite,
    dates,
    planned: open
      .filter((w) => w.kind === 'outing' && w.plannedOn)
      .sort((a, b) => a.plannedOn!.localeCompare(b.plannedOn!)),
    outings: open.filter((w) => w.kind === 'outing' && !w.plannedOn),
    gifts: open.filter((w) => w.kind === 'gift'),
    done: wishes.filter((w) => w.done).slice(0, 20),
  };
}
export type CoupleView = Awaited<ReturnType<typeof getCouple>>;
