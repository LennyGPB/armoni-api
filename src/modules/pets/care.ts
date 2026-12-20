import type { LocalDay } from '../../daily/day.js';

/** Animaux (logique pure, testée) : espèces, soins et leur rappel. */

export const SPECIES = [
  'dog',
  'cat',
  'rabbit',
  'bird',
  'fish',
  'other',
] as const;
export type Species = (typeof SPECIES)[number];

export const CARE_KINDS = [
  'vaccine',
  'vet',
  'deworm',
  'flea',
  'grooming',
  'other',
] as const;
export type CareKind = (typeof CARE_KINDS)[number];

/** Rythme proposé quand on n'en dit rien (modifiable ; le vétérinaire a le dernier mot). */
export const DEFAULT_REPEAT: Record<CareKind, number | null> = {
  vaccine: 12,
  vet: null,
  deworm: 3,
  flea: 1,
  grooming: null,
  other: null,
};

/** Même jour, n mois plus tard (31 janvier + 1 mois = 28 ou 29 février). */
export function addMonths(day: LocalDay, months: number): LocalDay {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last)))
    .toISOString()
    .slice(0, 10);
}

const normalize = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** L'animal dont on parle : par son nom, sinon par son espèce s'il est seul, sinon le seul animal. */
export function findPet<T extends { name: string; species: string }>(
  pets: readonly T[],
  name: string | null,
  species: string | null = null,
): T | null {
  if (name) {
    const wanted = normalize(name);
    return pets.find((pet) => normalize(pet.name) === wanted) ?? null;
  }
  const same = species ? pets.filter((pet) => pet.species === species) : pets;
  return same.length === 1 ? same[0] : null;
}
