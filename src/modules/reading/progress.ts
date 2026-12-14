/**
 * Progression de lecture : règles pures (testées), appliquées par le dump et les pages du module.
 */

import type { ReadingStatusKey } from './types.js';

export type { ReadingStatusKey };

export type ReadingState = {
  status: ReadingStatusKey;
  progressPages: number | null;
  progressPercent: number | null;
  startedAt: Date | null;
  finishedAt: Date | null;
};

export type ReadingEvent =
  | { kind: 'pages_read'; pages: number }
  | { kind: 'at_page'; page: number }
  | { kind: 'percent'; percent: number }
  | { kind: 'started' }
  | { kind: 'finished' }
  | { kind: 'abandoned' };

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Pourcentage déduit des pages quand le nombre de pages du livre est connu. */
export function percentFromPages(
  pages: number | null,
  pageCount: number | null,
): number | null {
  if (pages === null || !pageCount || pageCount <= 0) return null;
  return clamp(Math.round((pages / pageCount) * 100), 0, 100);
}

/** Applique un événement de lecture à l'état d'un livre de la bibliothèque. */
export function applyReadingEvent(
  state: ReadingState,
  event: ReadingEvent,
  pageCount: number | null,
  now: Date,
): ReadingState {
  const max = pageCount && pageCount > 0 ? pageCount : Number.POSITIVE_INFINITY;
  // Une lecture (pages, page, %) met le livre « en cours » — y compris une relecture d'un livre lu —
  // et le marque « lu » quand la dernière page est atteinte.
  const started = (next: ReadingState): ReadingState => {
    const done = next.progressPercent === 100;
    return {
      ...next,
      status: done ? 'READ' : 'READING',
      startedAt: next.startedAt ?? now,
      finishedAt: done ? now : next.status === 'READ' ? null : next.finishedAt,
    };
  };

  switch (event.kind) {
    case 'pages_read': {
      const pages = clamp(
        (state.progressPages ?? 0) + Math.max(0, event.pages),
        0,
        max,
      );
      return started({
        ...state,
        progressPages: pages,
        progressPercent:
          percentFromPages(pages, pageCount) ?? state.progressPercent,
      });
    }
    case 'at_page': {
      const pages = clamp(event.page, 0, max);
      return started({
        ...state,
        progressPages: pages,
        progressPercent:
          percentFromPages(pages, pageCount) ?? state.progressPercent,
      });
    }
    case 'percent': {
      const percent = clamp(Math.round(event.percent), 0, 100);
      const pages = pageCount
        ? Math.round((percent / 100) * pageCount)
        : state.progressPages;
      return started({
        ...state,
        progressPercent: percent,
        progressPages: pages,
      });
    }
    case 'started':
      return {
        ...state,
        status: 'READING',
        startedAt: state.startedAt ?? now,
        finishedAt: null,
      };
    case 'finished':
      return {
        ...state,
        status: 'READ',
        startedAt: state.startedAt ?? now,
        finishedAt: now,
        progressPercent: 100,
        progressPages: pageCount ?? state.progressPages,
      };
    case 'abandoned':
      return { ...state, status: 'ABANDONED' };
  }
}

/** Progression affichable (0–100) : le pourcentage, sinon déduit des pages. */
export function progressOf(
  state: Pick<ReadingState, 'progressPages' | 'progressPercent'>,
  pageCount: number | null,
): number {
  return (
    state.progressPercent ??
    percentFromPages(state.progressPages, pageCount) ??
    0
  );
}

/** Pages par jour attendues selon le rythme déclaré à l'onboarding (faute d'historique). */
const PACE_PAGES_PER_DAY: Record<string, number> = {
  weekly: 40,
  monthly: 10,
  less: 5,
};
const DEFAULT_PAGES_PER_DAY = 10;
const RECENT_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * « Encore ~X soirs » : pages restantes ÷ rythme récent. Le rythme = pages des sessions des
 * 14 derniers jours ÷ jours écoulés depuis la première de ces sessions (au moins 1, au plus 14) :
 * une lecture commencée aujourd'hui n'est pas diluée sur deux semaines. Sans session : rythme
 * déclaré à l'onboarding. Null si les pages restantes sont inconnues.
 */
export function eveningsLeft(input: {
  pageCount: number | null;
  progressPages: number | null;
  progressPercent: number | null;
  recentSessions: { pages: number; date: Date }[];
  now: Date;
  pace?: string | null;
}): number | null {
  const { pageCount } = input;
  if (!pageCount || pageCount <= 0) return null;
  const read =
    input.progressPages ??
    (input.progressPercent !== null
      ? Math.round((input.progressPercent / 100) * pageCount)
      : 0);
  const remaining = Math.max(0, pageCount - read);
  if (remaining === 0) return 0;

  const sessions = input.recentSessions.filter((s) => s.pages > 0);
  const total = sessions.reduce((sum, s) => sum + s.pages, 0);
  let perDay = PACE_PAGES_PER_DAY[input.pace ?? ''] ?? DEFAULT_PAGES_PER_DAY;
  if (total > 0) {
    const first = Math.min(...sessions.map((s) => s.date.getTime()));
    const elapsedDays = Math.floor((input.now.getTime() - first) / DAY_MS) + 1;
    perDay = total / Math.min(RECENT_DAYS, Math.max(1, elapsedDays));
  }
  return Math.max(1, Math.ceil(remaining / perDay));
}
