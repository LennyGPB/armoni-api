import { TZDate } from '@date-fns/tz';
import { addDays, format } from 'date-fns';

/**
 * Jours et heures LOCAUX de l'utilisateur (fuseau IANA). Un « jour » est une chaîne `YYYY-MM-DD` :
 * jamais d'objet Date pour un jour, pour éviter les décalages de fuseau.
 */

export type LocalDay = string;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isLocalDay(value: string): value is LocalDay {
  return DAY.test(value);
}

/** Heure locale `HH:mm` valide. */
export function isLocalTime(value: string): boolean {
  return TIME.test(value);
}

/** Jour local de l'instant `now` dans le fuseau. */
export function localDay(now: Date, timeZone: string): LocalDay {
  return format(new TZDate(now.getTime(), timeZone), 'yyyy-MM-dd');
}

/** Heure locale `HH:mm` de l'instant `now` dans le fuseau. */
export function localTime(now: Date, timeZone: string): string {
  return format(new TZDate(now.getTime(), timeZone), 'HH:mm');
}

/** Jour + n jours (n négatif : jours précédents). */
export function shiftDay(day: LocalDay, days: number): LocalDay {
  const [year, month, date] = day.split('-').map(Number);
  // Midi UTC : aucun changement d'heure ne fait changer de jour.
  return format(
    addDays(new Date(Date.UTC(year, month - 1, date, 12)), days),
    'yyyy-MM-dd',
  );
}

/** Instant d'une heure locale d'un jour donné (gère les changements d'heure). */
export function localInstant(
  day: LocalDay,
  time: string,
  timeZone: string,
): Date {
  const [year, month, date] = day.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(
    new TZDate(year, month - 1, date, hours, minutes, timeZone).getTime(),
  );
}

/** Bornes du jour local : [début, début du lendemain[. */
export function dayBounds(
  day: LocalDay,
  timeZone: string,
): { start: Date; end: Date } {
  return {
    start: localInstant(day, '00:00', timeZone),
    end: localInstant(shiftDay(day, 1), '00:00', timeZone),
  };
}

/** Nombre de jours de `from` à `to` (jours locaux). */
export function daysBetween(from: LocalDay, to: LocalDay): number {
  return Math.round(
    (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) /
      86_400_000,
  );
}

/** Valeur à écrire dans une colonne Postgres `DATE` (minuit UTC du jour). */
export function dayToDbDate(day: LocalDay): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** Colonne `DATE` lue en base → jour. */
export function dbDateToDay(date: Date): LocalDay {
  return date.toISOString().slice(0, 10);
}

/** L'heure locale actuelle a-t-elle atteint `time` (HH:mm) aujourd'hui ? */
export function isAfterLocalTime(
  now: Date,
  timeZone: string,
  time: string,
): boolean {
  return localTime(now, timeZone) >= time;
}

/**
 * Le cron (toutes les `windowMinutes`) doit-il déclencher maintenant pour cette heure locale ?
 * Vrai si l'heure cible est dans ]now - fenêtre, now], dans le fuseau de l'utilisateur.
 * Un jour de changement d'heure, une heure qui n'existe pas (ex. 02:30 au passage à l'heure d'été)
 * est déclenchée juste après le saut ; une heure qui existe deux fois ne l'est qu'une fois.
 */
export function isDueInWindow(
  now: Date,
  timeZone: string,
  time: string,
  windowMinutes = 15,
): boolean {
  const day = localDay(now, timeZone);
  const target = localInstant(day, time, timeZone).getTime();
  const elapsed = now.getTime() - target;
  return elapsed >= 0 && elapsed < windowMinutes * 60 * 1000;
}

/** Heures par défaut selon le rythme déclaré à l'onboarding. */
export function defaultDailyTimes(chronotype: string | null | undefined): {
  briefTime: string;
  checkinTime: string;
} {
  if (chronotype === 'early')
    return { briefTime: '07:00', checkinTime: '22:00' };
  if (chronotype === 'late')
    return { briefTime: '09:00', checkinTime: '23:30' };
  return { briefTime: '08:00', checkinTime: '22:30' };
}
