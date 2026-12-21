import { Controller, Get } from '@nestjs/common';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { defaultTimeZone, isTimeZone } from '../common/locale.js';
import { PROFILE_FIELDS } from '../dump/schemas.js';
import { MODULE_KEYS } from '../modules/registry.js';
import { prisma } from '../prisma/client.js';
import { IDENTITIES, isKnownOption, readRhythm } from '../profile/options.js';
import { syncProgress } from '../progress/service.js';
import { ACCENTS } from '../progress/themes.js';
import { getAccess } from '../premium/access.js';

type ModuleAnswers = Record<string, unknown>;

const isAnswers = (value: unknown): value is ModuleAnswers =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Profil & réglages (miroir de la page /profile de fluid-web) : portrait, sections,
 * modules, suggestions en attente, heures du brief / check-in, fuseau, thème d'accent.
 * Écritures : /rpc/profile/*, /rpc/progress/setAccentAction, POST /onboarding/generate.
 */
@Controller('views/profile')
export class ProfileViews {
  @Get()
  async page(@CurrentUserId() userId: string) {
    const [progress, access, user] = await Promise.all([
      syncProgress(userId),
      getAccess(userId),
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          email: true,
          timeZone: true,
          profile: {
            select: {
              aiSummary: true,
              startTitle: true,
              identityTags: true,
              identity: true,
              aspirations: true,
              interests: true,
              rhythm: true,
              tone: true,
              briefTime: true,
              checkinTime: true,
            },
          },
          modules: { select: { key: true, enabled: true, settings: true } },
          profileSuggestions: {
            where: { status: 'PENDING' },
            orderBy: { createdAt: 'desc' },
            take: 10,
            select: {
              id: true,
              field: true,
              proposedValue: true,
              reason: true,
            },
          },
        },
      }),
    ]);

    const profile = user.profile;
    return {
      email: user.email,
      startTitle: profile?.startTitle ?? null,
      aiSummary: profile?.aiSummary ?? null,
      sections: {
        identity: {
          identityTags: (profile?.identityTags ?? []).filter((tag) =>
            isKnownOption(IDENTITIES, tag),
          ),
          identity: profile?.identity ?? null,
        },
        aspirations: profile?.aspirations ?? [],
        interests: profile?.interests ?? [],
        rhythm: readRhythm(profile?.rhythm),
        tone: profile?.tone ?? 'BUDDY',
      },
      // Tous les modules, dans l'ordre du registre ; réponses vides pour Routines (ses réglages sont des habitudes).
      modules: MODULE_KEYS.map((key) => {
        const row = user.modules.find((module) => module.key === key);
        return {
          key,
          enabled: (row?.enabled ?? false) && !access.locked.has(key),
          answers:
            key !== 'ROUTINES' && isAnswers(row?.settings)
              ? Object.fromEntries(
                  Object.entries(row.settings).filter(([id]) => id !== 'align'),
                )
              : {},
        };
      }),
      suggestions: user.profileSuggestions.flatMap((s) => {
        const field = PROFILE_FIELDS.find((f) => f === s.field);
        return field && typeof s.proposedValue === 'string'
          ? [{ id: s.id, field, value: s.proposedValue, reason: s.reason }]
          : [];
      }),
      briefTime: profile?.briefTime ?? '08:00',
      checkinTime: profile?.checkinTime ?? '22:30',
      timeZone:
        user.timeZone && isTimeZone(user.timeZone)
          ? user.timeZone
          : defaultTimeZone,
      level: progress.level,
      accent: progress.accent,
      accents: ACCENTS.map((accent) => ({
        key: accent.key,
        level: accent.level,
        unlocked: accent.level <= progress.level,
      })),
    };
  }
}
