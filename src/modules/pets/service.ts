import {
  dayToDbDate,
  dbDateToDay,
  daysBetween,
  shiftDay,
  type LocalDay,
} from '../../daily/day.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../prisma/client.js';

import { addMonths } from './care.js';

export async function getPets(userId: string, today: LocalDay) {
  const pets = await prisma.pet.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      name: true,
      species: true,
      birthDate: true,
      mealsPerDay: true,
      meals: { where: { date: dayToDbDate(today) }, select: { slot: true } },
      weights: {
        orderBy: { date: 'desc' },
        take: 24,
        select: { date: true, grams: true },
      },
      cares: {
        where: {
          OR: [
            { doneAt: null },
            { date: { gte: dayToDbDate(shiftDay(today, -730)) } },
          ],
        },
        orderBy: { date: 'asc' },
      },
    },
  });
  return pets.map((pet) => {
    const cares = pet.cares.map((care) => {
      const day = dbDateToDay(care.date);
      return {
        id: care.id,
        kind: care.kind,
        title: care.title,
        day,
        time: care.time,
        repeatMonths: care.repeatMonths,
        done: care.doneAt !== null,
        inDays: daysBetween(today, day),
      };
    });
    return {
      id: pet.id,
      name: pet.name,
      species: pet.species,
      birthDate: pet.birthDate ? dbDateToDay(pet.birthDate) : null,
      mealsPerDay: pet.mealsPerDay,
      fed: pet.meals.map((m) => m.slot).filter((s) => s < pet.mealsPerDay),
      weights: pet.weights
        .map((w) => ({ day: dbDateToDay(w.date), grams: w.grams }))
        .reverse(),
      upcoming: cares.filter((c) => !c.done),
      done: cares
        .filter((c) => c.done)
        .reverse()
        .slice(0, 12),
    };
  });
}
export type PetView = Awaited<ReturnType<typeof getPets>>[number];

/** Soins à faire jusqu'à `days` jours devant (en retard compris), le plus proche d'abord. */
export async function getDueCares(
  userId: string,
  today: LocalDay,
  days: number,
) {
  const cares = await prisma.petCare.findMany({
    where: {
      pet: { userId },
      doneAt: null,
      date: { lte: dayToDbDate(shiftDay(today, days)) },
    },
    orderBy: { date: 'asc' },
    take: 50,
    select: {
      id: true,
      kind: true,
      title: true,
      date: true,
      time: true,
      pet: { select: { name: true } },
    },
  });
  return cares.map((care) => {
    const day = dbDateToDay(care.date);
    return {
      id: care.id,
      kind: care.kind,
      title: care.title,
      day,
      time: care.time,
      pet: care.pet.name,
      inDays: daysBetween(today, day),
    };
  });
}

/** Coche un soin ; s'il revient, le suivant est créé tout seul (et retiré si on décoche). */
export async function setCareDone(
  tx: Prisma.TransactionClient,
  userId: string,
  careId: string,
  done: boolean,
  today: LocalDay,
): Promise<boolean> {
  const care = await tx.petCare.findFirst({
    where: { id: careId, pet: { userId } },
  });
  if (!care) return false;
  if (done === (care.doneAt !== null)) return true;
  if (!done) {
    if (care.nextId)
      await tx.petCare.deleteMany({
        where: { id: care.nextId, petId: care.petId, doneAt: null },
      });
    await tx.petCare.update({
      where: { id: care.id },
      data: { doneAt: null, nextId: null },
    });
    return true;
  }
  const next = care.repeatMonths
    ? await tx.petCare.create({
        data: {
          petId: care.petId,
          kind: care.kind,
          title: care.title,
          repeatMonths: care.repeatMonths,
          date: dayToDbDate(addMonths(today, care.repeatMonths)),
        },
        select: { id: true },
      })
    : null;
  await tx.petCare.update({
    where: { id: care.id },
    data: { doneAt: new Date(), nextId: next?.id ?? null },
  });
  return true;
}
