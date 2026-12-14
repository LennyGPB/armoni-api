/**
 * Courbe des niveaux (logique pure, testée).
 * XP totale pour atteindre le niveau L : 25·(L−1) + 6·(L−1)^2,45, arrondie à la dizaine.
 * Repères (usage normal ≈ 70 XP/jour, puis x1,5 et x2 avec la série) :
 * niveau 5 ≈ 280 XP (3-4 jours), niveau 20 ≈ 8 600 XP (2-3 mois), niveau 50 ≈ 84 000 XP (plus d'un an).
 */

export const MAX_LEVEL = 99;

export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  const n = Math.min(level, MAX_LEVEL) - 1;
  return Math.round((25 * n + 6 * n ** 2.45) / 10) * 10;
}

/** Niveau correspondant à une XP totale. */
export function levelFromXp(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level += 1;
  return level;
}

export type LevelInfo = {
  level: number;
  /** XP gagnée depuis le début du niveau. */
  current: number;
  /** XP du niveau (de son début au suivant). */
  span: number;
  /** XP restante avant le niveau suivant. */
  left: number;
  /** 0 à 1. */
  ratio: number;
  max: boolean;
};

/**
 * Où en est l'utilisateur. `reached` = niveau déjà atteint (on ne perd jamais un niveau,
 * même si une action annulée fait redescendre l'XP sous le seuil : la jauge reste alors à 0).
 */
export function levelInfo(xp: number, reached = 1): LevelInfo {
  const level = Math.max(reached, levelFromXp(xp));
  if (level >= MAX_LEVEL)
    return {
      level: MAX_LEVEL,
      current: 0,
      span: 0,
      left: 0,
      ratio: 1,
      max: true,
    };
  const start = xpForLevel(level);
  const span = xpForLevel(level + 1) - start;
  const current = Math.max(0, xp - start);
  return {
    level,
    current,
    span,
    left: Math.max(0, span - current),
    ratio: span > 0 ? Math.min(1, current / span) : 0,
    max: false,
  };
}

/** Paliers qui débloquent un titre. */
export const TITLE_TIERS = [
  1, 3, 5, 8, 12, 16, 20, 25, 30, 40, 50, 65, 80, 99,
] as const;

export type TitleTier = (typeof TITLE_TIERS)[number];

/** Palier atteint pour un niveau (le dernier ≤ niveau). */
export function tierFor(level: number): TitleTier {
  let tier: TitleTier = TITLE_TIERS[0];
  for (const value of TITLE_TIERS) if (value <= level) tier = value;
  return tier;
}

/** Prochain palier (ou null au sommet). */
export function nextTier(level: number): TitleTier | null {
  return TITLE_TIERS.find((value) => value > level) ?? null;
}

/** Richesse de l'entité FLUID : plus de nuances, de mouvement, de profondeur, par paliers. */
export function entityTier(level: number): 0 | 1 | 2 | 3 {
  if (level >= 30) return 3;
  if (level >= 15) return 2;
  if (level >= 5) return 1;
  return 0;
}
