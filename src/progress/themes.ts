/**
 * Thèmes d'accent débloqués par niveau : variantes sobres de l'accent et de l'entité FLUID.
 * Les couleurs sont dans globals.css (`:root[data-accent=…]`), le choix dans un cookie
 * (lu avant le premier paint) et dans `UserProgress.accent`.
 */

export const ACCENTS = [
  { key: 'green', level: 1 },
  { key: 'ocean', level: 4 },
  { key: 'lavender', level: 8 },
  { key: 'sand', level: 14 },
  { key: 'rose', level: 22 },
  { key: 'moss', level: 35 },
] as const;

export type AccentKey = (typeof ACCENTS)[number]['key'];

export const ACCENT_COOKIE = 'fluid-accent';

export function isAccentKey(value: unknown): value is AccentKey {
  return (
    typeof value === 'string' && ACCENTS.some((accent) => accent.key === value)
  );
}

export function accentUnlocked(key: AccentKey, level: number): boolean {
  return ACCENTS.some((accent) => accent.key === key && accent.level <= level);
}
