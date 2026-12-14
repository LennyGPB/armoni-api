import { TZDate } from '@date-fns/tz';
import { addDays, addWeeks, format, getDay, isValid, parse } from 'date-fns';
import { z } from 'zod';

/**
 * Résolution des dates relatives.
 * L'IA ne calcule jamais une date : elle décrit ce que l'utilisateur a dit (`DateRef`),
 * et ce module le convertit en date locale à partir de « maintenant » et du fuseau.
 * Aucune dépendance serveur : utilisable partout (tests, eval, client).
 */

export const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const PARTS_OF_DAY = [
  'morning',
  'noon',
  'afternoon',
  'evening',
  'night',
] as const;
export type PartOfDay = (typeof PARTS_OF_DAY)[number];

/** Heure retenue quand l'utilisateur ne donne qu'un moment de la journée (« demain soir »). */
export const PART_OF_DAY_TIME: Record<PartOfDay, string> = {
  morning: '09:00',
  noon: '12:00',
  afternoon: '15:00',
  evening: '19:00',
  night: '22:00',
};

/**
 * Ce que l'IA renvoie : la date telle que l'utilisateur l'a exprimée.
 * Champs facultatifs (`nullish`) et pas de `.int()` : la sortie du modèle est revalidée et arrondie ici.
 */
export const dateRefSchema = z
  .object({
    day: z
      .enum([
        'today',
        'tomorrow',
        'day_after_tomorrow',
        'yesterday',
        'day_before_yesterday',
      ])
      .nullish()
      .describe(
        'Named relative day: "aujourd\'hui"/"ce soir" → today, "demain" → tomorrow, "hier" → yesterday.',
      ),
    inDays: z
      .number()
      .nullish()
      .describe('Offset in days: "dans 3 jours" → 3, "il y a 2 jours" → -2.'),
    inWeeks: z
      .number()
      .nullish()
      .describe(
        'Offset in weeks: "dans 2 semaines" → 2, "la semaine prochaine" → 1.',
      ),
    weekday: z
      .enum(WEEKDAYS)
      .nullish()
      .describe('Day of the week named by the user: "samedi" → saturday.'),
    weekOffset: z
      .enum(['next', 'last'])
      .nullish()
      .describe(
        'Only when the user explicitly says it: "samedi prochain"/"next Saturday" → next, "samedi dernier"/"last Saturday" → last. Otherwise null.',
      ),
    date: z
      .string()
      .nullish()
      .describe(
        'Explicit calendar date, "YYYY-MM-DD" if the year is given, otherwise "MM-DD": "le 3 décembre" → "12-03".',
      ),
    time: z
      .string()
      .nullish()
      .describe('Explicit clock time in 24h "HH:mm": "à 18h30" → "18:30".'),
    partOfDay: z
      .enum(PARTS_OF_DAY)
      .nullish()
      .describe(
        'Vague moment: "ce soir"/"demain soir" → evening, "le matin" → morning.',
      ),
  })
  .describe(
    'When it happens, as the user said it. Never compute the calendar date yourself.',
  );

export type DateRef = z.infer<typeof dateRefSchema>;

/** `future` : tâches, voyages (« samedi » = le prochain). `past` : journaux (« samedi » = le dernier). */
export type DateDirection = 'future' | 'past';

export type ResolvedDate = {
  /** Date locale "YYYY-MM-DD". */
  date: string;
  /** Heure locale "HH:mm", ou null si seule la date est connue. */
  time: string | null;
};

export const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const LOCAL_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const RELATIVE_DAY_OFFSET: Record<NonNullable<DateRef['day']>, number> = {
  day_before_yesterday: -2,
  yesterday: -1,
  today: 0,
  tomorrow: 1,
  day_after_tomorrow: 2,
};

export function isValidLocalDate(value: string): boolean {
  return (
    LOCAL_DATE_RE.test(value) && isValid(parse(value, 'yyyy-MM-dd', new Date()))
  );
}

/** Normalise "9h", "9:5", "18h30", "18:30" → "HH:mm". */
export function normalizeTime(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{1,2})\s*(?:[:hH.]\s*(\d{1,2})?)?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Aujourd'hui, à minuit, dans le fuseau de l'utilisateur. */
function localToday(now: Date, timeZone: string): TZDate {
  const local = new TZDate(now, timeZone);
  return new TZDate(
    local.getFullYear(),
    local.getMonth(),
    local.getDate(),
    timeZone,
  );
}

function toLocalDate(day: Date): string {
  return format(day, 'yyyy-MM-dd');
}

function resolveCalendarDate(
  value: string,
  today: TZDate,
  direction: DateDirection,
  timeZone: string,
): TZDate | null {
  const full = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const partial = /^(?:--)?(\d{1,2})-(\d{1,2})$/.exec(value);
  if (full) {
    const candidate = `${full[1]}-${full[2].padStart(2, '0')}-${full[3].padStart(2, '0')}`;
    if (!isValidLocalDate(candidate)) return null;
    return new TZDate(
      Number(full[1]),
      Number(full[2]) - 1,
      Number(full[3]),
      timeZone,
    );
  }
  if (partial) {
    const month = Number(partial[1]);
    const day = Number(partial[2]);
    const year = today.getFullYear();
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!isValidLocalDate(candidate)) return null;
    let date = new TZDate(year, month - 1, day, timeZone);
    // Sans année : la prochaine occurrence (futur) ou la dernière (passé).
    if (direction === 'future' && date < today)
      date = new TZDate(year + 1, month - 1, day, timeZone);
    if (direction === 'past' && date > today)
      date = new TZDate(year - 1, month - 1, day, timeZone);
    return date;
  }
  return null;
}

function resolveWeekday(
  weekday: Weekday,
  weekOffset: 'next' | 'last' | null,
  today: TZDate,
  direction: DateDirection,
): TZDate {
  const target = WEEKDAYS.indexOf(weekday);
  const current = getDay(today);
  const goBack =
    weekOffset === 'last' || (weekOffset === null && direction === 'past');
  if (goBack) {
    // Dernière occurrence strictement avant aujourd'hui.
    const diff = (current - target + 7) % 7 || 7;
    return addDays(today, -diff);
  }
  // Prochaine occurrence strictement après aujourd'hui (« samedi » dit un samedi = la semaine suivante).
  const diff = (target - current + 7) % 7 || 7;
  return addDays(today, diff);
}

/**
 * Convertit une `DateRef` en date locale. Renvoie `null` si la référence est vide ou inexploitable.
 * Priorité : date explicite > jour nommé > décalage en jours > décalage en semaines > jour de la semaine.
 */
export function resolveDateRef(
  ref: DateRef | null | undefined,
  options: { now: Date; timeZone: string; direction: DateDirection },
): ResolvedDate | null {
  if (!ref) return null;
  const { now, timeZone, direction } = options;
  const inDays = ref.inDays ?? null;
  const inWeeks = ref.inWeeks ?? null;
  const today = localToday(now, timeZone);

  let day: Date | null = null;
  if (ref.date) day = resolveCalendarDate(ref.date, today, direction, timeZone);
  if (!day && ref.day) day = addDays(today, RELATIVE_DAY_OFFSET[ref.day]);
  if (!day && inDays !== null && Number.isFinite(inDays)) {
    day = addDays(today, Math.trunc(inDays));
  }
  if (!day && inWeeks !== null && Number.isFinite(inWeeks)) {
    day = addWeeks(today, Math.trunc(inWeeks));
  }
  if (!day && ref.weekday) {
    day = resolveWeekday(ref.weekday, ref.weekOffset ?? null, today, direction);
  }

  const time =
    normalizeTime(ref.time ?? null) ??
    (ref.partOfDay ? PART_OF_DAY_TIME[ref.partOfDay] : null);

  // Heure seule (« à 18h ») : aujourd'hui, ou demain si l'heure est déjà passée pour une tâche.
  if (!day && time) {
    day = today;
    if (direction === 'future') {
      const local = new TZDate(now, timeZone);
      const nowTime = format(local, 'HH:mm');
      if (time <= nowTime && !ref.partOfDay) day = addDays(today, 1);
    }
  }

  if (!day) return null;
  return { date: toLocalDate(day), time };
}

/** Date locale du jour, pour les journaux sans date (« j'ai dépensé 12 € » = aujourd'hui). */
export function localTodayString(now: Date, timeZone: string): string {
  return toLocalDate(localToday(now, timeZone));
}

/** Instant UTC correspondant à une date/heure locale (pour `Item.date`). Minuit local si pas d'heure. */
export function toInstant(
  date: string,
  time: string | null,
  timeZone: string,
): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = (time ?? '00:00').split(':').map(Number);
  return new Date(
    new TZDate(year, month - 1, day, hours, minutes, timeZone).getTime(),
  );
}
