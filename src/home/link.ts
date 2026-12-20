import { daysBetween, type LocalDay } from '../daily/day.js';

/**
 * Liens entre modules (logique pure, testée) : au plus une proposition par jour, acceptée d'une
 * touche. Ce qui concerne aujourd'hui passe d'abord. `key` : la même n'est jamais reposée.
 */
export type DayLink =
  /** Mal dormi, et une séance prévue : plus courte aujourd'hui. */
  | { kind: 'SLEEP'; key: string; from: number; to: number }
  /** Sortie ce soir, et un dîner prévu : le dîner saute, les courses s'ajustent. */
  | { kind: 'OUTING'; key: string; title: string; meal: string; mealId: string }
  /** Voyage tout proche : les habitudes en pause jusqu'au retour. */
  | {
      kind: 'TRIP';
      key: string;
      title: string;
      tripId: string;
      from: LocalDay;
      to: LocalDay;
    }
  /** Date importante dans la semaine : penser au cadeau. */
  | {
      kind: 'GIFT';
      key: string;
      title: string;
      inDays: number;
      gift: string | null;
    };

export type LinkFacts = {
  today: LocalDay;
  night: { durationMin: number | null; quality: number | null } | null;
  sleepGoalMin: number;
  /** Séance prévue aujourd'hui, pas encore faite. `light` : déjà allégée. */
  session: { durationMin: number; shorterMin: number; light: boolean } | null;
  outing: { id: string; text: string } | null;
  dinner: { id: string; title: string } | null;
  trips: { id: string; title: string; from: LocalDay; to: LocalDay }[];
  activeHabits: number;
  dates: {
    id: string;
    title: string;
    kind: string;
    next: LocalDay;
    inDays: number;
  }[];
  gift: string | null;
};

/** Voyage annoncé trois jours avant ; une seule nuit ne mérite pas de pause. */
const TRIP_NOTICE_DAYS = 3;
const GIFT_NOTICE_DAYS = 7;
const SHORT_NIGHT_MIN = 90;
const WORTH_SHORTENING_MIN = 25;

export const answerId = (link: { kind: string; key: string }) =>
  `${link.kind}:${link.key}`;

export function pickLink(
  facts: LinkFacts,
  /** Réponses déjà données (`answerId`). */
  answered: ReadonlySet<string>,
): DayLink | null {
  return (
    candidates(facts).find((link) => !answered.has(answerId(link))) ?? null
  );
}

function candidates(f: LinkFacts): DayLink[] {
  const links: DayLink[] = [];
  const badNight =
    f.night !== null &&
    (f.night.quality === 1 ||
      (f.night.durationMin !== null &&
        f.night.durationMin < f.sleepGoalMin - SHORT_NIGHT_MIN));
  if (
    badNight &&
    f.session &&
    !f.session.light &&
    f.session.durationMin >= WORTH_SHORTENING_MIN
  )
    links.push({
      kind: 'SLEEP',
      key: f.today,
      from: f.session.durationMin,
      to: f.session.shorterMin,
    });
  if (f.outing && f.dinner)
    links.push({
      kind: 'OUTING',
      key: `${f.outing.id}:${f.today}`,
      title: f.outing.text,
      meal: f.dinner.title,
      mealId: f.dinner.id,
    });
  if (f.activeHabits > 0)
    for (const trip of f.trips) {
      const inDays = daysBetween(f.today, trip.from);
      if (
        inDays <= TRIP_NOTICE_DAYS &&
        trip.to > f.today &&
        trip.to > trip.from
      )
        links.push({
          kind: 'TRIP',
          key: `${trip.id}:${trip.from}`,
          title: trip.title,
          tripId: trip.id,
          // Déjà parti : la pause commence aujourd'hui, le passé ne change pas.
          from: trip.from > f.today ? trip.from : f.today,
          to: trip.to,
        });
    }
  for (const date of f.dates)
    if (
      date.kind !== 'other' &&
      date.inDays >= 1 &&
      date.inDays <= GIFT_NOTICE_DAYS
    )
      links.push({
        kind: 'GIFT',
        key: `${date.id}:${date.next}`,
        title: date.title,
        inDays: date.inDays,
        gift: f.gift,
      });
  return links;
}
