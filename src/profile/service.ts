import { z } from 'zod';

import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../prisma/client.js';
import { isModuleKey, MODULE_KEYS, type ModuleKey } from '../modules/keys.js';
import {
  moduleAnswersSchema,
  readRoutinesSettings,
} from '../modules/registry.js';
import { moduleSettings } from '../modules/owner.js';

import {
  aspirationsStepSchema,
  identityStepSchema,
  interestsStepSchema,
  modulesStepSchema,
  rhythmStepSchema,
  toneStepSchema,
} from './options.js';

/**
 * Écritures du profil, partagées par l'onboarding et la page Profil.
 * Chaque entrée est revalidée avec Zod : rien de ce qui vient du client n'est cru sur parole.
 */

export const PROFILE_SECTIONS = [
  'identity',
  'aspirations',
  'interests',
  'rhythm',
  'tone',
] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

export function isProfileSection(value: unknown): value is ProfileSection {
  return (
    typeof value === 'string' &&
    (PROFILE_SECTIONS as readonly string[]).includes(value)
  );
}

function sectionData(
  section: ProfileSection,
  raw: unknown,
): Prisma.UserProfileUpdateInput | null {
  switch (section) {
    case 'identity': {
      const parsed = identityStepSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
    case 'aspirations': {
      const parsed = aspirationsStepSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
    case 'interests': {
      const parsed = interestsStepSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
    case 'rhythm': {
      const parsed = rhythmStepSchema.safeParse(raw);
      return parsed.success ? { rhythm: parsed.data.rhythm } : null;
    }
    case 'tone': {
      const parsed = toneStepSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
  }
}

/** Enregistre une section du profil. Renvoie false si les données sont invalides. */
export async function saveProfileSection(
  userId: string,
  section: ProfileSection,
  raw: unknown,
  extra: { onboardingStep?: string } = {},
): Promise<boolean> {
  const data = sectionData(section, raw);
  if (!data) return false;
  const update = { ...data, ...extra };
  await prisma.userProfile.upsert({
    where: { userId },
    // `create` n'accepte pas les opérations de mise à jour : les sections sont des valeurs simples.
    create: {
      userId,
      ...(update as Omit<Prisma.UserProfileCreateInput, 'user'>),
    },
    update,
  });
  return true;
}

export async function saveOnboardingStep(
  userId: string,
  step: string,
): Promise<void> {
  await prisma.userProfile.upsert({
    where: { userId },
    create: { userId, onboardingStep: step },
    update: { onboardingStep: step },
  });
}

/** Active exactement les modules choisis ; les autres sont désactivés (leurs réponses sont gardées). */
export async function saveEnabledModules(
  userId: string,
  raw: unknown,
): Promise<boolean> {
  const parsed = modulesStepSchema.safeParse(raw);
  if (!parsed.success) return false;
  const selected = parsed.data.modules;
  await prisma.$transaction([
    ...selected.map((key) =>
      prisma.userModule.upsert({
        where: { userId_key: { userId, key } },
        create: { userId, key, enabled: true },
        update: { enabled: true },
      }),
    ),
    prisma.userModule.updateMany({
      where: { userId, key: { notIn: selected } },
      data: { enabled: false },
    }),
  ]);
  return true;
}

export async function setModuleEnabled(
  userId: string,
  key: unknown,
  enabled: boolean,
): Promise<'ok' | 'invalid' | 'last_module'> {
  if (!isModuleKey(key)) return 'invalid';
  if (!enabled) {
    const others = await prisma.userModule.count({
      where: { userId, enabled: true, key: { not: key } },
    });
    if (others === 0) return 'last_module';
  }
  await prisma.userModule.upsert({
    where: { userId_key: { userId, key } },
    create: { userId, key, enabled },
    update: { enabled },
  });
  return 'ok';
}

/** Enregistre les réponses d'un module (et l'active). Les réglages propres à Routines sont conservés. */
export async function saveModuleAnswers(
  userId: string,
  key: unknown,
  raw: unknown,
): Promise<boolean> {
  if (!isModuleKey(key) || key === 'ROUTINES') return false;
  const parsed = moduleAnswersSchema(key).safeParse(raw);
  if (!parsed.success) return false;
  const settings = JSON.parse(
    JSON.stringify(parsed.data),
  ) as Prisma.InputJsonObject;
  // Réglage propre au Sommeil (« caler mon brief »), absent des réponses : gardé.
  const align =
    key === 'SLEEP' ? (await moduleSettings(userId, key)).align : undefined;
  if (typeof align === 'boolean') Object.assign(settings, { align });
  await prisma.userModule.upsert({
    where: { userId_key: { userId, key } },
    create: { userId, key, enabled: true, settings },
    update: { enabled: true, settings },
  });
  return true;
}

export async function enabledModules(userId: string): Promise<ModuleKey[]> {
  const rows = await prisma.userModule.findMany({
    where: { userId, enabled: true },
    select: { key: true },
  });
  return MODULE_KEYS.filter((key) => rows.some((row) => row.key === key));
}

// ─── Habitudes (Routines) ────────────────────────────────────

const keptHabitsSchema = z.array(z.string().trim().min(1).max(80)).max(5);

/**
 * Ajoute les habitudes gardées par l'utilisateur (table `Habit`, tous les jours par défaut).
 * Seules celles proposées par l'IA sont acceptées : le client ne peut pas injecter de texte
 * arbitraire par ce chemin.
 */
export async function keepSuggestedHabits(
  userId: string,
  raw: unknown,
  /** true (fin d'onboarding) : les propositions non gardées sont abandonnées. */
  clearRest = true,
): Promise<boolean> {
  const parsed = keptHabitsSchema.safeParse(raw);
  if (!parsed.success) return false;
  const routines = await prisma.userModule.findUnique({
    where: { userId_key: { userId, key: 'ROUTINES' } },
    select: { settings: true },
  });
  if (!routines) return parsed.data.length === 0;
  const settings = readRoutinesSettings(routines.settings);
  const kept = parsed.data.filter((name) =>
    settings.suggestedHabits.includes(name),
  );
  const existing = await prisma.habit.findMany({
    where: { userId, status: { not: 'ARCHIVED' } },
    select: { name: true },
  });
  const known = new Set(existing.map((habit) => habit.name));
  const fresh = kept.filter((name) => !known.has(name));
  await prisma.$transaction([
    ...(fresh.length > 0
      ? [
          prisma.habit.createMany({
            data: fresh.map((name) => ({ userId, name })),
          }),
        ]
      : []),
    prisma.userModule.update({
      where: { userId_key: { userId, key: 'ROUTINES' } },
      data: {
        settings: {
          ...settings,
          habits: [],
          suggestedHabits: clearRest
            ? []
            : settings.suggestedHabits.filter((name) => !kept.includes(name)),
        },
      },
    }),
  ]);
  return true;
}

/** Retire une habitude depuis le profil : archivée (son historique est conservé). */
export async function removeHabit(
  userId: string,
  habitId: unknown,
): Promise<boolean> {
  if (typeof habitId !== 'string') return false;
  const { count } = await prisma.habit.updateMany({
    where: { id: habitId, userId },
    data: { status: 'ARCHIVED' },
  });
  return count === 1;
}
