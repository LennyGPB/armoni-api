import {
  defaultTimeZone,
  isLocale,
  isTimeZone,
  type Locale,
} from '../common/locale.js';
import { prisma } from '../prisma/client.js';

import { isLocalTime, localDay, type LocalDay } from './day.js';

export type UserClock = {
  userId: string;
  locale: Locale;
  timeZone: string;
  firstName: string | null;
  briefTime: string;
  checkinTime: string;
  briefPush: boolean;
  checkinPush: boolean;
  today: LocalDay;
};

/** Fuseau, langue, horaires et jour local d'un utilisateur. */
export async function getUserClock(
  userId: string,
  now = new Date(),
): Promise<UserClock> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      name: true,
      locale: true,
      timeZone: true,
      profile: {
        select: {
          briefTime: true,
          checkinTime: true,
          briefPush: true,
          checkinPush: true,
        },
      },
    },
  });
  const timeZone =
    user.timeZone && isTimeZone(user.timeZone)
      ? user.timeZone
      : defaultTimeZone;
  const profile = user.profile;
  return {
    userId,
    locale: isLocale(user.locale) ? user.locale : 'fr',
    timeZone,
    firstName: user.name?.trim().split(/\s+/)[0] || null,
    briefTime:
      profile && isLocalTime(profile.briefTime) ? profile.briefTime : '08:00',
    checkinTime:
      profile && isLocalTime(profile.checkinTime)
        ? profile.checkinTime
        : '22:30',
    briefPush: profile?.briefPush ?? true,
    checkinPush: profile?.checkinPush ?? true,
    today: localDay(now, timeZone),
  };
}
