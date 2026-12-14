import { habitTokens } from '../routines/match.js';

import type { PlanSession } from './types.js';

/** Mots qui désignent « la séance » sans préciser (→ la séance prévue du jour). */
const GENERIC = new Set([
  'seanc',
  'sport',
  'entra',
  'worko',
  'train',
  'trein',
  'muscu',
  'salle',
]);

/** Mots sans contenu (« faite », « terminée », « done ») : ignorés. */
const FILLER = new Set([
  'faite',
  'fini',
  'finie',
  'finis',
  'termi',
  'done',
  'finis',
  'compl',
  'boucl',
  'today',
  'aujou',
  'matin',
  'soir',
]);

/**
 * La séance notée (« séance pecs faite », « muscu ») correspond-elle à la séance prévue du jour ?
 * Oui si elle est générique, ou si un mot rejoint le titre ou la cible de la séance.
 * Le cardio précis (« couru 5 km ») ne correspond que si la séance prévue en parle.
 */
export function matchesPlannedSession(
  activity: string,
  session: PlanSession,
): boolean {
  const said = habitTokens(activity).filter((token) => !FILLER.has(token));
  if (said.length === 0) return false;
  const target = new Set([
    ...habitTokens(session.title),
    ...habitTokens(session.focus),
  ]);
  if (said.some((token) => target.has(token))) return true;
  return said.every((token) => GENERIC.has(token));
}

/** Séance de sport pour l'habitude Routines (« Sport », « Faire du sport », « Salle »…). */
export function isSportHabit(name: string): boolean {
  return habitTokens(name).some(
    (token) => token === 'sport' || GENERIC.has(token),
  );
}
