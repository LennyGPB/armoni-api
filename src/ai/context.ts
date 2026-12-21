import {
  defaultTimeZone,
  isLocale,
  isTimeZone,
  type Locale,
} from '../common/locale.js';
import type { DumpUserContext } from '../dump/run.js';
import { defaultCurrency, readBudgetCurrency } from '../modules/registry.js';
import { localDay } from '../daily/day.js';
import { hardDayReason } from '../daily/hard-day.js';
import { prisma } from '../prisma/client.js';
import type { ToneKey } from '../profile/options.js';
import { formatUserContext } from './user-context.js';
import { openModules } from '../premium/access.js';

/**
 * Contexte utilisateur injecté dans les prompts (miroir de fluid-web/src/lib/ai/context.ts) :
 * portrait, aspirations, modules actifs et réglages, ton, langue, fuseau.
 */
export type UserContext = DumpUserContext & {
  locale: Locale;
  timeZone: string;
  tone: ToneKey;
};

const GENTLE = {
  mood: '- Right now: a hard day for them. Whatever the preferred tone, be gentle: no pressure, no jokes about it, smaller steps. Do not mention that you know unless they bring it up.',
  sleep:
    '- Right now: a bad night. Whatever the preferred tone, be gentle: lighter suggestions, no pressure.',
} as const;

export async function getUserContext(
  userId: string,
  options: {
    timeZone?: string;
    /** false pour (re)générer le portrait : l'ancien ne doit pas servir de modèle. */
    withPortrait?: boolean;
  } = {},
): Promise<UserContext> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      locale: true,
      timeZone: true,
      profile: true,
      modules: { select: { key: true, enabled: true, settings: true } },
      habits: { where: { status: 'ACTIVE' }, select: { id: true, name: true } },
    },
  });

  const locale: Locale = isLocale(user.locale) ? user.locale : 'fr';
  const timeZone =
    options.timeZone ??
    (user.timeZone && isTimeZone(user.timeZone)
      ? user.timeZone
      : defaultTimeZone);
  const tone: ToneKey = user.profile?.tone ?? 'BUDDY';
  const { profileText, enabledModules } = formatUserContext({
    aiSummary:
      options.withPortrait === false ? null : (user.profile?.aiSummary ?? null),
    identityTags: user.profile?.identityTags ?? [],
    identity: user.profile?.identity ?? null,
    aspirations: user.profile?.aspirations ?? [],
    interests: user.profile?.interests ?? [],
    rhythm: user.profile?.rhythm,
    tone,
    // Habitudes (module Routines) : la table `Habit` fait foi.
    modules: (await openModules(userId, user.modules)).map((module) =>
      module.key === 'ROUTINES'
        ? {
            ...module,
            settings: {
              ...(typeof module.settings === 'object' && module.settings
                ? module.settings
                : {}),
              habits: user.habits,
            },
          }
        : module,
    ),
  });
  // Jour difficile : le ton s'adoucit partout. Un échec ici ne doit rien bloquer.
  const hard = await hardDayReason(
    userId,
    localDay(new Date(), timeZone),
    enabledModules,
  ).catch(() => null);
  const budget = user.modules.find(
    (module) => module.key === 'BUDGET',
  )?.settings;

  return {
    profileText: hard ? `${profileText}\n${GENTLE[hard]}` : profileText,
    enabledModules,
    defaultCurrency:
      readBudgetCurrency(budget) ?? defaultCurrency(locale, timeZone),
    locale,
    timeZone,
    tone,
  };
}
