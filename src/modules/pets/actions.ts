import { z } from 'zod';

import { lockFor } from '../../common/lock.js';
import { getUserClock } from '../../daily/clock.js';
import { dayToDbDate } from '../../daily/day.js';
import { prisma } from '../../prisma/client.js';
import {
  currentUser,
  daySchema,
  enableModule,
  idSchema,
  INVALID,
  timeSchema,
  type ActionResult,
} from '../owner.js';

import { CARE_KINDS, SPECIES } from './care.js';
import { setCareDone } from './service.js';

const MAX_PETS = 12;

const petSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  species: z.enum(SPECIES),
  birthDate: daySchema.nullable(),
  mealsPerDay: z.number().int().min(1).max(5),
});

const ownedPet = (userId: string, petId: string) =>
  prisma.pet.findFirst({
    where: { id: petId, userId },
    select: { id: true, mealsPerDay: true },
  });

/** Ajoute un animal, ou le modifie (`petId`). */
export async function savePetAction(
  input: unknown,
  petId: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = petSchema.safeParse(input);
  const id = idSchema.nullable().safeParse(petId ?? null);
  if (!userId || !parsed.success || !id.success) return INVALID;
  const { birthDate, ...rest } = parsed.data;
  const data = {
    ...rest,
    birthDate: birthDate ? dayToDbDate(birthDate) : null,
  };
  if (id.data) {
    const { count } = await prisma.pet.updateMany({
      where: { id: id.data, userId },
      data,
    });
    return count === 1 ? { ok: true, id: id.data } : INVALID;
  }
  if ((await prisma.pet.count({ where: { userId } })) >= MAX_PETS)
    return INVALID;
  await enableModule(userId, 'PETS');
  const pet = await prisma.pet.create({
    data: { userId, ...data },
    select: { id: true },
  });
  return { ok: true, id: pet.id };
}

export async function deletePetAction(petId: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const id = idSchema.safeParse(petId);
  if (!userId || !id.success) return INVALID;
  await prisma.pet.deleteMany({ where: { id: id.data, userId } });
  return { ok: true };
}

/** Repas du jour donné (ou décoché). */
export async function feedPetAction(
  petId: unknown,
  slot: unknown,
  fed: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = z
    .object({
      id: idSchema,
      slot: z.number().int().min(0).max(4),
      fed: z.boolean(),
    })
    .safeParse({ id: petId, slot, fed });
  if (!userId || !parsed.success) return INVALID;
  const pet = await ownedPet(userId, parsed.data.id);
  if (!pet || parsed.data.slot >= pet.mealsPerDay) return INVALID;
  const { today } = await getUserClock(userId);
  const key = {
    petId: pet.id,
    date: dayToDbDate(today),
    slot: parsed.data.slot,
  };
  if (parsed.data.fed)
    await prisma.petMeal.upsert({
      where: { petId_date_slot: key },
      create: key,
      update: {},
    });
  else await prisma.petMeal.deleteMany({ where: key });
  return { ok: true };
}

/** Poids du jour, en grammes. */
export async function weighPetAction(
  petId: unknown,
  grams: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = z
    .object({ id: idSchema, grams: z.number().int().min(1).max(200_000) })
    .safeParse({ id: petId, grams });
  if (!userId || !parsed.success) return INVALID;
  const pet = await ownedPet(userId, parsed.data.id);
  if (!pet) return INVALID;
  const { today } = await getUserClock(userId);
  const key = { petId: pet.id, date: dayToDbDate(today) };
  await prisma.petWeight.upsert({
    where: { petId_date: key },
    create: { ...key, grams: parsed.data.grams },
    update: { grams: parsed.data.grams },
  });
  return { ok: true };
}

const careSchema = z.strictObject({
  kind: z.enum(CARE_KINDS),
  title: z.string().trim().max(80).nullable(),
  date: daySchema,
  time: timeSchema.nullable(),
  repeatMonths: z.number().int().min(1).max(36).nullable(),
});

/** Prévoit un soin, ou le modifie (`careId`). */
export async function saveCareAction(
  petId: unknown,
  input: unknown,
  careId: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = careSchema.safeParse(input);
  const ids = z
    .object({ pet: idSchema, care: idSchema.nullable() })
    .safeParse({ pet: petId, care: careId ?? null });
  if (!userId || !parsed.success || !ids.success) return INVALID;
  const pet = await ownedPet(userId, ids.data.pet);
  if (!pet) return INVALID;
  const { date, title, ...rest } = parsed.data;
  const data = { ...rest, title: title || null, date: dayToDbDate(date) };
  if (ids.data.care) {
    const { count } = await prisma.petCare.updateMany({
      where: { id: ids.data.care, petId: pet.id },
      data,
    });
    return count === 1 ? { ok: true } : INVALID;
  }
  if (
    (await prisma.petCare.count({ where: { petId: pet.id, doneAt: null } })) >=
    50
  )
    return INVALID;
  await prisma.petCare.create({ data: { petId: pet.id, ...data } });
  return { ok: true };
}

export async function setCareDoneAction(
  careId: unknown,
  done: unknown,
): Promise<ActionResult> {
  const userId = await currentUser();
  const parsed = z
    .object({ id: idSchema, done: z.boolean() })
    .safeParse({ id: careId, done });
  if (!userId || !parsed.success) return INVALID;
  const { today } = await getUserClock(userId);
  const ok = await prisma.$transaction(async (tx) => {
    // Double tap : le soin suivant n'est créé qu'une fois.
    await lockFor(tx, 'pet-care', userId);
    return setCareDone(tx, userId, parsed.data.id, parsed.data.done, today);
  });
  return ok ? { ok: true } : INVALID;
}

export async function deleteCareAction(careId: unknown): Promise<ActionResult> {
  const userId = await currentUser();
  const id = idSchema.safeParse(careId);
  if (!userId || !id.success) return INVALID;
  await prisma.petCare.deleteMany({ where: { id: id.data, pet: { userId } } });
  return { ok: true };
}
