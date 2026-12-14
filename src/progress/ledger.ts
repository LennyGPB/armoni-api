import type { LocalDay } from '../daily/day.js';

import {
  alignedBonus,
  streakMultiplier,
  XP_RULES,
  xpAmount,
  type XpSourceKey,
} from './rules.js';
import { priorStreak } from './streak.js';

/**
 * Registre de l'XP (logique pure, testée). L'XP n'est jamais déclarée à la main : elle est
 * déduite des données (habitudes cochées, séances, livres…). À chaque synchronisation, on compare
 * les « faits » trouvés en base avec les gains déjà enregistrés :
 * - un fait nouveau → un gain (plafond par jour, bonus aligné, multiplicateur de série) ;
 * - un gain dont le fait a disparu (coche annulée, dump annulé) → annulé ;
 * - un fait revenu (re-coché) → le gain annulé est rétabli, sans doublon.
 * Un gain déjà enregistré garde son montant : rien ne bouge rétroactivement.
 */

export type XpFact = {
  source: XpSourceKey;
  /** Identifiant stable de l'action (unique par source). */
  key: string;
  day: LocalDay;
  aligned?: boolean;
  label?: string | null;
  /** Récompense propre (quêtes). */
  reward?: number;
};

export type LedgerEvent = {
  source: XpSourceKey;
  key: string;
  day: LocalDay;
  amount: number;
  revoked: boolean;
};

export type NewGain = {
  source: XpSourceKey;
  key: string;
  day: LocalDay;
  base: number;
  bonus: number;
  multiplier: number;
  amount: number;
  backfill: boolean;
  label: string | null;
  /** Un gain annulé qui revient (même ligne, rétablie). */
  restore: boolean;
};

export type LedgerPlan = {
  gains: NewGain[];
  /** Gains à annuler (`source:key`). */
  revoke: { source: XpSourceKey; key: string }[];
};

const id = (source: string, key: string) => `${source}:${key}`;

const SOURCE_ORDER = Object.keys(XP_RULES) as XpSourceKey[];

export function planLedger(input: {
  existing: LedgerEvent[];
  facts: XpFact[];
  /** Premier jour couvert par les faits (null = tout l'historique) : rien n'est annulé avant. */
  windowStart: LocalDay | null;
  /** Mise en service : avant, c'est un rattrapage (ni série ni bonus). */
  startDay: LocalDay;
}): LedgerPlan {
  const { existing, windowStart, startDay } = input;
  // Un seul fait par action (le premier).
  const facts = new Map<string, XpFact>();
  for (const fact of input.facts)
    if (!facts.has(id(fact.source, fact.key)))
      facts.set(id(fact.source, fact.key), fact);

  const revoke: LedgerPlan['revoke'] = [];
  const kept: LedgerEvent[] = [];
  const byId = new Map<string, LedgerEvent>();
  for (const event of existing) {
    byId.set(id(event.source, event.key), event);
    if (event.revoked) continue;
    const inWindow = windowStart === null || event.day >= windowStart;
    if (inWindow && !facts.has(id(event.source, event.key))) {
      revoke.push({ source: event.source, key: event.key });
    } else {
      kept.push(event);
    }
  }

  // Jours actifs et compteurs (source, jour) des gains conservés.
  const active = new Set<LocalDay>();
  const perDay = new Map<string, number>();
  for (const event of kept) {
    if (XP_RULES[event.source].action) active.add(event.day);
    perDay.set(
      id(event.source, event.day),
      (perDay.get(id(event.source, event.day)) ?? 0) + 1,
    );
  }

  const fresh = [...facts.values()]
    .filter((fact) => {
      const event = byId.get(id(fact.source, fact.key));
      return !event || event.revoked;
    })
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) ||
        a.key.localeCompare(b.key),
    );

  const gains: NewGain[] = [];
  for (const fact of fresh) {
    const rule = XP_RULES[fact.source];
    const slot = id(fact.source, fact.day);
    const count = perDay.get(slot) ?? 0;
    if (count >= rule.dailyCap) continue;
    perDay.set(slot, count + 1);

    const base = fact.reward ?? rule.xp;
    const backfill = fact.day < startDay;
    const bonus = !backfill && fact.aligned ? alignedBonus(base) : 0;
    const multiplier =
      !backfill && rule.action
        ? streakMultiplier(priorStreak(active, fact.day))
        : 1;
    if (rule.action) active.add(fact.day);
    gains.push({
      source: fact.source,
      key: fact.key,
      day: fact.day,
      base,
      bonus,
      multiplier,
      amount: xpAmount({ base, bonus, multiplier }),
      backfill,
      label: fact.label ?? null,
      restore: byId.has(id(fact.source, fact.key)),
    });
  }
  return { gains, revoke };
}

/** Jours actifs (au moins une action utile non annulée). */
export function activeDays(
  events: { source: XpSourceKey; day: LocalDay; revoked: boolean }[],
) {
  const days = new Set<LocalDay>();
  for (const event of events)
    if (!event.revoked && XP_RULES[event.source].action) days.add(event.day);
  return days;
}
