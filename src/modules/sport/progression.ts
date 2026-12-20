import type { Exercise, PlanSession } from './types.js';

/** Ce qui a été fait la dernière fois sur un exercice. */
export type LastPerformance = {
  sets: {
    reps: number | null;
    weightKg: number | null;
    durationSec: number | null;
  }[];
};

/**
 * Objectifs de la prochaine séance, progression douce : si toutes les séries prévues ont été
 * faites au niveau prévu la dernière fois → un cran de plus (charge +2,5 kg, sinon +1 répétition,
 * sinon +10 % de durée). Sinon on garde le niveau réellement atteint.
 */
export function nextTargets(
  exercise: Exercise,
  last: LastPerformance | null,
): Exercise {
  if (!last || last.sets.length === 0) return exercise;
  const completedAll = last.sets.length >= exercise.sets;
  const best = {
    reps: Math.max(0, ...last.sets.map((s) => s.reps ?? 0)) || null,
    weightKg: Math.max(0, ...last.sets.map((s) => s.weightKg ?? 0)) || null,
    durationSec:
      Math.max(0, ...last.sets.map((s) => s.durationSec ?? 0)) || null,
  };
  const hitTarget =
    completedAll &&
    (exercise.reps === null || (best.reps ?? 0) >= exercise.reps) &&
    (exercise.durationSec === null ||
      (best.durationSec ?? 0) >= exercise.durationSec);

  const base: Exercise = {
    ...exercise,
    weightKg: best.weightKg ?? exercise.weightKg,
    reps: exercise.reps === null ? null : (best.reps ?? exercise.reps),
    durationSec:
      exercise.durationSec === null
        ? null
        : (best.durationSec ?? exercise.durationSec),
  };
  if (!hitTarget)
    return { ...base, reps: exercise.reps, durationSec: exercise.durationSec };

  if (base.weightKg !== null && base.weightKg > 0)
    return { ...base, weightKg: Math.round((base.weightKg + 2.5) * 2) / 2 };
  if (base.reps !== null) return { ...base, reps: Math.min(50, base.reps + 1) };
  if (base.durationSec !== null)
    return {
      ...base,
      durationSec: Math.min(7200, Math.round((base.durationSec * 1.1) / 5) * 5),
    };
  return base;
}

/** Séance allégée (énergie basse la veille) : une série de moins, durées raccourcies d'un quart. */
export function lighten(exercise: Exercise): Exercise {
  return {
    ...exercise,
    sets: Math.max(1, exercise.sets - 1),
    durationSec:
      exercise.durationSec === null
        ? null
        : Math.max(5, Math.round((exercise.durationSec * 0.75) / 5) * 5),
  };
}

/** Séance plus courte pour aujourd'hui (acceptée après une mauvaise nuit) : un tiers de moins. */
export const shorten = <T extends PlanSession>(session: T): T => ({
  ...session,
  durationMin: Math.max(10, Math.round((session.durationMin * 0.67) / 5) * 5),
});
