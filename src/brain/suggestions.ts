import { shiftDay } from '../daily/day.js';

import type { BrainDataset } from './dataset.js';

/**
 * Questions proposées sur l'écran vide (logique pure, testée), selon les modules actifs et
 * ce qui se passe en ce moment. Clés de traduction `brain.suggestions.*`.
 */
export type Suggestion =
  | {
      key:
        | 'budgetWeek'
        | 'spentRestaurants'
        | 'workoutsMonth'
        | 'tonight'
        | 'thirtyMinutes'
        | 'recentNotes'
        | 'whatToRead'
        | 'whenRead';
    }
  | { key: 'habitStreak'; habit: string }
  | { key: 'nextBook'; book: string }
  | { key: 'tripPrep'; trip: string };

export function suggestionsFor(ds: BrainDataset, hour: number): Suggestion[] {
  const list: Suggestion[] = [];
  const has = (key: BrainDataset['modules'][number]) =>
    ds.modules.includes(key);

  // Le soir : le repas d'abord.
  if (has('FOOD') && hour >= 16) list.push({ key: 'tonight' });
  if (has('TRAVEL')) {
    const soon = ds.trips.find(
      (t) =>
        t.startDay &&
        t.startDay > ds.today &&
        t.startDay <= shiftDay(ds.today, 30),
    );
    if (soon) list.push({ key: 'tripPrep', trip: soon.destination });
  }
  if (has('BUDGET'))
    list.push(
      ds.envelopes.some((e) => e.period === 'WEEK')
        ? { key: 'budgetWeek' }
        : { key: 'spentRestaurants' },
    );
  if (has('ROUTINES')) {
    const best = [...ds.habits]
      .filter((h) => h.status === 'ACTIVE')
      .sort((a, b) => b.checks.length - a.checks.length)[0];
    if (best) list.push({ key: 'habitStreak', habit: best.name });
  }
  if (has('READING')) {
    const current = ds.books.find((b) => b.status === 'READING');
    list.push(
      current
        ? { key: 'nextBook', book: current.title }
        : { key: 'whatToRead' },
    );
  }
  if (has('SPORT')) list.push({ key: 'workoutsMonth' });
  if (has('FOOD') && hour < 16) list.push({ key: 'tonight' });
  list.push({ key: 'thirtyMinutes' }, { key: 'recentNotes' });
  return list.slice(0, 4);
}
