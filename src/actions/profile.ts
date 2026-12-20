import { revalidatePath } from '../rpc/next.js';
import { cookies } from '../rpc/next.js';
import { z } from 'zod';

import { isTimeZone } from '../common/locale.js';

const TIME_ZONE_COOKIE = 'tz';
import { PROFILE_FIELDS } from '../dump/schemas.js';
import { auth } from '../rpc/next.js';
import { isEnabled } from '../modules/owner.js';
import { setAligned } from '../modules/sleep/service.js';
import { prisma } from '../prisma/client.js';
import { PREFERENCE_COOKIE_MAX_AGE } from '../rpc/next.js';
import { applyProfileSuggestion } from '../profile/apply.js';
import {
  isProfileSection,
  keepSuggestedHabits,
  removeHabit,
  saveModuleAnswers,
  saveProfileSection,
  setModuleEnabled,
} from '../profile/service.js';

export type ProfileActionResult =
  | { ok: true }
  | {
      ok: false;
      error: 'unauthorized' | 'invalid' | 'last_module' | 'generation';
    };

async function userId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

function done(): ProfileActionResult {
  revalidatePath('/profile');
  return { ok: true };
}

export async function updateProfileSection(
  section: unknown,
  data: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (
    !isProfileSection(section) ||
    !(await saveProfileSection(id, section, data))
  ) {
    return { ok: false, error: 'invalid' };
  }
  return done();
}

export async function toggleModule(
  key: unknown,
  enabled: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (typeof enabled !== 'boolean') return { ok: false, error: 'invalid' };
  const result = await setModuleEnabled(id, key, enabled);
  return result === 'ok' ? done() : { ok: false, error: result };
}

/** Mini-onboarding d'un module : enregistre ses réponses et l'active. */
export async function saveModuleSettings(
  key: unknown,
  answers: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (!(await saveModuleAnswers(id, key, answers)))
    return { ok: false, error: 'invalid' };
  return done();
}

// regeneratePortrait : côté app, POST /onboarding/generate (même plafond IA).

export async function deleteHabit(
  habitId: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (!(await removeHabit(id, habitId))) return { ok: false, error: 'invalid' };
  return done();
}

/** Ajoute une habitude proposée par l'IA (les autres propositions restent disponibles). */
export async function addSuggestedHabit(
  name: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (!(await keepSuggestedHabits(id, [name], false)))
    return { ok: false, error: 'invalid' };
  return done();
}

export async function resolveSuggestion(
  suggestionId: unknown,
  accept: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (typeof suggestionId !== 'string' || typeof accept !== 'boolean') {
    return { ok: false, error: 'invalid' };
  }
  const suggestion = await prisma.profileSuggestion.findFirst({
    where: { id: suggestionId, userId: id, status: 'PENDING' },
  });
  if (!suggestion) return { ok: false, error: 'invalid' };

  const field = PROFILE_FIELDS.find((f) => f === suggestion.field);
  const value =
    typeof suggestion.proposedValue === 'string'
      ? suggestion.proposedValue
      : null;
  await prisma.$transaction(async (tx) => {
    if (accept && field && value)
      await applyProfileSuggestion(tx, id, field, value);
    await tx.profileSuggestion.update({
      where: { id: suggestion.id },
      data: { status: accept ? 'ACCEPTED' : 'DISMISSED' },
    });
  });
  return done();
}

/** Fuseau choisi explicitement : enregistré sur l'utilisateur et utilisé pour l'affichage. */
export async function updateTimeZone(
  timeZone: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  if (!isTimeZone(timeZone)) return { ok: false, error: 'invalid' };
  await prisma.user.update({ where: { id }, data: { timeZone } });
  (await cookies()).set(`${TIME_ZONE_COOKIE}-pref`, timeZone, {
    path: '/',
    maxAge: PREFERENCE_COOKIE_MAX_AGE,
    sameSite: 'lax',
  });
  return done();
}

const dailyTimesSchema = z.object({
  briefTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  checkinTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

/** Heures du brief du matin et du check-in du soir (HH:mm, heure locale). */
export async function updateDailyTimes(
  input: unknown,
): Promise<ProfileActionResult> {
  const id = await userId();
  if (!id) return { ok: false, error: 'unauthorized' };
  const parsed = dailyTimesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalid' };
  await prisma.userProfile.upsert({
    where: { userId: id },
    create: { userId: id, ...parsed.data },
    update: parsed.data,
  });
  // Réglées à la main : le Sommeil ne les change plus tout seul.
  if (await isEnabled(id, 'SLEEP')) await setAligned(id, false);
  revalidatePath('/');
  return done();
}
