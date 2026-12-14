/** Une série passée (pour les records). */
export type SetRecord = {
  exerciseKey: string;
  exerciseName: string;
  reps: number | null;
  weightKg: number | null;
  durationSec: number | null;
};

export type PersonalRecord = {
  exerciseKey: string;
  exerciseName: string;
  kind: 'weight' | 'reps' | 'duration';
  value: number;
};

/** Meilleure valeur par exercice : charge max, sinon répétitions max, sinon durée max. */
export function bestsByExercise(
  sets: SetRecord[],
): Map<string, PersonalRecord> {
  const bests = new Map<string, PersonalRecord>();
  for (const set of sets) {
    const candidate: PersonalRecord | null =
      set.weightKg && set.weightKg > 0
        ? {
            exerciseKey: set.exerciseKey,
            exerciseName: set.exerciseName,
            kind: 'weight',
            value: set.weightKg,
          }
        : set.reps
          ? {
              exerciseKey: set.exerciseKey,
              exerciseName: set.exerciseName,
              kind: 'reps',
              value: set.reps,
            }
          : set.durationSec
            ? {
                exerciseKey: set.exerciseKey,
                exerciseName: set.exerciseName,
                kind: 'duration',
                value: set.durationSec,
              }
            : null;
    if (!candidate) continue;
    const current = bests.get(set.exerciseKey);
    const rank = { weight: 3, reps: 2, duration: 1 } as const;
    if (
      !current ||
      rank[candidate.kind] > rank[current.kind] ||
      (candidate.kind === current.kind && candidate.value > current.value)
    )
      bests.set(set.exerciseKey, candidate);
  }
  return bests;
}

/** Records battus par une nouvelle séance (comparés à tout l'historique d'avant). */
export function newRecords(
  previous: SetRecord[],
  session: SetRecord[],
): PersonalRecord[] {
  const before = bestsByExercise(previous);
  const after = bestsByExercise(session);
  const records: PersonalRecord[] = [];
  for (const [key, best] of after) {
    const old = before.get(key);
    // Premier essai : pas un record (rien à battre).
    if (old && best.kind === old.kind && best.value > old.value)
      records.push(best);
  }
  return records;
}
