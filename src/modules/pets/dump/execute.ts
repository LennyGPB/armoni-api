import { dayToDbDate, localDay, localInstant } from '../../../daily/day.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DumpExecuteContext, ModuleDumpTools } from '../../types.js';

import { addMonths, findPet } from '../care.js';

/** L'animal de l'action, ajouté s'il n'existe pas encore (deux actions : un seul ajout). */
async function petFor(
  tx: Prisma.TransactionClient,
  ctx: DumpExecuteContext,
  args: { petId: string | null; pet: string; species: string | null },
): Promise<string> {
  const pets = await tx.pet.findMany({
    where: { userId: ctx.userId },
    select: { id: true, name: true, species: true },
  });
  const known =
    pets.find((pet) => pet.id === args.petId) ?? findPet(pets, args.pet);
  if (known) return known.id;
  const pet = await tx.pet.create({
    data: {
      userId: ctx.userId,
      name: args.pet,
      species: args.species ?? 'other',
    },
    select: { id: true },
  });
  return pet.id;
}

export const petsDumpTools: ModuleDumpTools = {
  addPetCare: {
    execute: async (tx, ctx, action) => {
      const { kind, title, date, time, repeatMonths, done } = action.args;
      const petId = await petFor(tx, ctx, action.args);
      const next =
        done && repeatMonths
          ? await tx.petCare.create({
              data: {
                petId,
                kind,
                title,
                repeatMonths,
                date: dayToDbDate(addMonths(date, repeatMonths)),
              },
              select: { id: true },
            })
          : null;
      await tx.petCare.create({
        data: {
          petId,
          kind,
          title,
          date: dayToDbDate(date),
          time,
          repeatMonths,
          doneAt: done ? localInstant(date, '12:00', ctx.timeZone) : null,
          nextId: next?.id ?? null,
        },
      });
    },
  },
  logPetWeight: {
    execute: async (tx, ctx, action) => {
      const key = {
        petId: await petFor(tx, ctx, action.args),
        date: dayToDbDate(localDay(ctx.now, ctx.timeZone)),
      };
      const grams = Math.max(1, Math.round(action.args.kg * 1000));
      await tx.petWeight.upsert({
        where: { petId_date: key },
        create: { ...key, grams },
        update: { grams },
      });
    },
  },
};
