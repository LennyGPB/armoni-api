/**
 * Barème de l'XP (logique pure, testée). Tout l'ajustement se fait ici :
 * gain de base, plafond par jour, et ce qui compte comme « jour actif ».
 */

export const XP_SOURCES = [
  'BRIEF_READ',
  'CHECKIN',
  'HABIT',
  'MEAL_COOKED',
  'TASK_DONE',
  'READING',
  'WORKOUT',
  'BOOK_FINISHED',
  'ENVELOPE_WEEK',
  'SAVINGS_GOAL',
  'TRIP',
  'QUEST',
  'REVIEW',
  'MENTAL',
  'SLEEP',
  'PETS',
  'COUPLE',
  'PREMIUM',
] as const;
export type XpSourceKey = (typeof XP_SOURCES)[number];

type Rule = {
  /** XP de base (une quête porte sa propre récompense). */
  xp: number;
  /** Nombre maximal de gains de cette source par jour : impossible de farmer. */
  dailyCap: number;
  /** Une action de l'utilisateur : rend le jour « actif » et profite du multiplicateur de série. */
  action: boolean;
};

export const XP_RULES: Record<XpSourceKey, Rule> = {
  BRIEF_READ: { xp: 5, dailyCap: 1, action: true },
  CHECKIN: { xp: 5, dailyCap: 1, action: true },
  HABIT: { xp: 10, dailyCap: 8, action: true },
  MEAL_COOKED: { xp: 10, dailyCap: 2, action: true },
  TASK_DONE: { xp: 5, dailyCap: 10, action: true },
  READING: { xp: 15, dailyCap: 2, action: true },
  WORKOUT: { xp: 20, dailyCap: 2, action: true },
  BOOK_FINISHED: { xp: 100, dailyCap: 2, action: true },
  // Résultats (calculés, pas des gestes) : pas de multiplicateur, ne rendent pas le jour actif.
  ENVELOPE_WEEK: { xp: 50, dailyCap: 1, action: false },
  SAVINGS_GOAL: { xp: 150, dailyCap: 2, action: false },
  TRIP: { xp: 150, dailyCap: 1, action: false },
  QUEST: { xp: 0, dailyCap: 3, action: false },
  // Revue hebdo faite : un geste (jour actif), une fois par semaine.
  REVIEW: { xp: 30, dailyCap: 1, action: true },
  // Humeur, gratitude ou respiration ; une nuit notée ; un soin fait ; une sortie à deux.
  MENTAL: { xp: 5, dailyCap: 2, action: true },
  SLEEP: { xp: 5, dailyCap: 1, action: true },
  PETS: { xp: 15, dailyCap: 2, action: true },
  COUPLE: { xp: 20, dailyCap: 1, action: true },
  // Bienvenue dans Premium : une seule fois par compte, pas un geste du jour.
  PREMIUM: { xp: 50, dailyCap: 1, action: false },
};

/** Multiplicateur selon la série globale des jours précédents : x1,5 après 7 jours, x2 après 30. */
export function streakMultiplier(priorStreak: number): number {
  if (priorStreak >= 30) return 2;
  if (priorStreak >= 7) return 1.5;
  return 1;
}

/** Bonus « aligné » (action liée à une aspiration du profil) : +20 %, au moins +2. */
export function alignedBonus(base: number): number {
  return Math.max(2, Math.round(base * 0.2));
}

/**
 * Aspirations (clés du profil) que sert chaque type d'action. Une habitude, elle, est alignée
 * quand elle a été reliée à une aspiration (champ `aspiration`).
 */
export const ASPIRATION_LINKS: Partial<Record<XpSourceKey, readonly string[]>> =
  {
    READING: ['cultured', 'curious', 'focused'],
    WORKOUT: ['fit', 'healthier', 'disciplined'],
    MEAL_COOKED: ['healthier', 'balanced'],
    TASK_DONE: ['organized', 'disciplined', 'entrepreneur'],
    CHECKIN: ['serene', 'balanced'],
    MENTAL: ['serene', 'balanced', 'confident'],
    SLEEP: ['healthier', 'balanced', 'focused'],
    COUPLE: ['sociable', 'balanced'],
  };

export function isAligned(
  source: XpSourceKey,
  aspirations: readonly string[],
): boolean {
  const links = ASPIRATION_LINKS[source];
  return !!links && links.some((key) => aspirations.includes(key));
}

/** Montant final d'un gain. */
export function xpAmount(input: {
  base: number;
  bonus: number;
  multiplier: number;
}): number {
  return Math.round((input.base + input.bonus) * input.multiplier);
}
