import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Prisma } from '../generated/prisma/client.js';
import {
  MODULE_KEYS,
  moduleAnswersSchema,
  readRoutinesSettings,
  type ModuleKey,
} from '../modules/registry.js';
import { moduleSettings } from '../modules/owner.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  aspirationsStepSchema,
  identityStepSchema,
  interestsStepSchema,
  modulesStepSchema,
  rhythmStepSchema,
  toneStepSchema,
} from '../profile/options.js';

/**
 * Écritures du profil (miroir de fluid-web/src/lib/profile/service.ts).
 * Toute entrée est revalidée avec Zod ; chaque requête est limitée à `userId`.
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
): Prisma.UserProfileUncheckedCreateWithoutUserInput | null {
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

const keptHabitsSchema = z.array(z.string().trim().min(1).max(80)).max(5);

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  /** Enregistre une section du profil. false si les données sont invalides. */
  async saveSection(
    userId: string,
    section: ProfileSection,
    raw: unknown,
  ): Promise<boolean> {
    const data = sectionData(section, raw);
    if (!data) return false;
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return true;
  }

  async saveOnboardingStep(userId: string, step: string): Promise<void> {
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, onboardingStep: step },
      update: { onboardingStep: step },
    });
  }

  /** Active exactement les modules choisis ; les autres sont désactivés (réponses gardées). */
  async saveEnabledModules(userId: string, raw: unknown): Promise<boolean> {
    const parsed = modulesStepSchema.safeParse(raw);
    if (!parsed.success) return false;
    const selected = parsed.data.modules;
    await this.prisma.$transaction([
      ...selected.map((key) =>
        this.prisma.userModule.upsert({
          where: { userId_key: { userId, key } },
          create: { userId, key, enabled: true },
          update: { enabled: true },
        }),
      ),
      this.prisma.userModule.updateMany({
        where: { userId, key: { notIn: selected } },
        data: { enabled: false },
      }),
    ]);
    return true;
  }

  /** Réponses d'un module (et l'active). Routines n'a pas de questions. */
  async saveModuleAnswers(
    userId: string,
    key: ModuleKey,
    raw: unknown,
  ): Promise<boolean> {
    if (key === 'ROUTINES') return false;
    const parsed = moduleAnswersSchema(key).safeParse(raw);
    if (!parsed.success) return false;
    const settings = JSON.parse(
      JSON.stringify(parsed.data),
    ) as Prisma.InputJsonObject;
    // Réglage propre au Sommeil (« caler mon brief »), absent des réponses : gardé.
    const align =
      key === 'SLEEP' ? (await moduleSettings(userId, key)).align : undefined;
    if (typeof align === 'boolean') Object.assign(settings, { align });
    await this.prisma.userModule.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, key, enabled: true, settings },
      update: { enabled: true, settings },
    });
    return true;
  }

  async enabledModules(userId: string): Promise<ModuleKey[]> {
    const rows = await this.prisma.userModule.findMany({
      where: { userId, enabled: true },
      select: { key: true },
    });
    return MODULE_KEYS.filter((key) => rows.some((row) => row.key === key));
  }

  /**
   * Ajoute les habitudes gardées (table `Habit`). Seules celles proposées par l'IA sont
   * acceptées : le client ne peut pas injecter de texte arbitraire par ce chemin.
   */
  async keepSuggestedHabits(userId: string, raw: unknown): Promise<boolean> {
    const parsed = keptHabitsSchema.safeParse(raw);
    if (!parsed.success) return false;
    const routines = await this.prisma.userModule.findUnique({
      where: { userId_key: { userId, key: 'ROUTINES' } },
      select: { settings: true },
    });
    if (!routines) return parsed.data.length === 0;
    const settings = readRoutinesSettings(routines.settings);
    const kept = parsed.data.filter((name) =>
      settings.suggestedHabits.includes(name),
    );
    const existing = await this.prisma.habit.findMany({
      where: { userId, status: { not: 'ARCHIVED' } },
      select: { name: true },
    });
    const known = new Set(existing.map((habit) => habit.name));
    const fresh = kept.filter((name) => !known.has(name));
    await this.prisma.$transaction([
      ...(fresh.length > 0
        ? [
            this.prisma.habit.createMany({
              data: fresh.map((name) => ({ userId, name })),
            }),
          ]
        : []),
      this.prisma.userModule.update({
        where: { userId_key: { userId, key: 'ROUTINES' } },
        data: { settings: { ...settings, habits: [], suggestedHabits: [] } },
      }),
    ]);
    return true;
  }
}
