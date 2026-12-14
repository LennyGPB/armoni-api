import { describe, expect, it } from 'vitest';

import { shiftDay } from '../daily/day.js';

import { badgeProgress } from './badges.js';
import { planLedger, type LedgerEvent, type XpFact } from './ledger.js';
import {
  entityTier,
  levelFromXp,
  levelInfo,
  tierFor,
  xpForLevel,
} from './level.js';
import {
  clampTarget,
  questReward,
  questState,
  targetRange,
  type WeekData,
} from './quests.js';
import { alignedBonus, streakMultiplier, XP_RULES } from './rules.js';
import { globalStreak, priorStreak } from './streak.js';

const days = (from: string, count: number) =>
  Array.from({ length: count }, (_, i) => shiftDay(from, i));

describe('niveaux', () => {
  it('la courbe monte toujours, et vite au début', () => {
    for (let level = 2; level <= 99; level += 1)
      expect(xpForLevel(level)).toBeGreaterThan(xpForLevel(level - 1));
    expect(xpForLevel(1)).toBe(0);
    // Niveau 5 en 3-4 jours d'usage normal (≈ 70-90 XP/jour).
    expect(xpForLevel(5)).toBeGreaterThanOrEqual(210);
    expect(xpForLevel(5)).toBeLessThanOrEqual(360);
    // Niveau 20 en quelques mois (≈ 100 XP/jour avec les séries).
    expect(xpForLevel(20) / 100).toBeGreaterThan(60);
    expect(xpForLevel(20) / 100).toBeLessThan(120);
    // Niveau 50 après un an et plus (≈ 180 XP/jour avec x2).
    expect(xpForLevel(50) / 180).toBeGreaterThan(365);
  });

  it("niveau et jauge depuis l'XP", () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(xpForLevel(5))).toBe(5);
    expect(levelFromXp(xpForLevel(5) - 1)).toBe(4);
    const info = levelInfo(xpForLevel(3) + 10);
    expect(info.level).toBe(3);
    expect(info.current).toBe(10);
    expect(info.left).toBe(xpForLevel(4) - xpForLevel(3) - 10);
  });

  it("on ne perd jamais un niveau, même si l'XP redescend", () => {
    const info = levelInfo(xpForLevel(6) - 20, 6);
    expect(info.level).toBe(6);
    expect(info.current).toBe(0);
  });

  it("paliers de titres et richesse de l'entité", () => {
    expect(tierFor(1)).toBe(1);
    expect(tierFor(4)).toBe(3);
    expect(tierFor(99)).toBe(99);
    expect(entityTier(1)).toBe(0);
    expect(entityTier(5)).toBe(1);
    expect(entityTier(30)).toBe(3);
  });
});

describe('série globale', () => {
  it("compte les jours actifs, aujourd'hui ne casse pas la série", () => {
    const active = new Set(days('2026-12-01', 5));
    expect(globalStreak(active, '2026-12-05').current).toBe(5);
    expect(globalStreak(active, '2026-12-06').current).toBe(5);
  });

  it('2 jokers par mois, puis la série casse', () => {
    const active = new Set([
      '2026-12-01',
      '2026-12-02',
      '2026-12-04',
      '2026-12-06',
      '2026-12-08',
    ]);
    const streak = globalStreak(active, '2026-12-08');
    // 03 et 05 couverts par les jokers, 07 casse.
    expect(streak.current).toBe(1);
    expect(streak.best).toBe(4);
    expect(streak.jokersLeft).toBe(0);
  });

  it('série précédant un jour (multiplicateur)', () => {
    const active = new Set(days('2026-12-01', 7));
    expect(priorStreak(active, '2026-12-08')).toBe(7);
    expect(priorStreak(active, '2026-12-04')).toBe(3);
  });

  it('multiplicateur x1,5 après 7 jours, x2 après 30', () => {
    expect(streakMultiplier(6)).toBe(1);
    expect(streakMultiplier(7)).toBe(1.5);
    expect(streakMultiplier(30)).toBe(2);
  });
});

describe("registre de l'XP", () => {
  const start = '2026-12-01';
  const plan = (
    facts: XpFact[],
    existing: LedgerEvent[] = [],
    windowStart: string | null = null,
  ) => planLedger({ existing, facts, windowStart, startDay: start });

  it('un fait nouveau rapporte son barème', () => {
    const { gains } = plan([
      { source: 'WORKOUT', key: 'w1', day: '2026-12-02' },
    ]);
    expect(gains).toHaveLength(1);
    expect(gains[0].amount).toBe(20);
  });

  it('plafond par jour : impossible de farmer', () => {
    const facts: XpFact[] = Array.from({ length: 50 }, (_, i) => ({
      source: 'HABIT' as const,
      key: `h${i}:2026-12-02`,
      day: '2026-12-02',
    }));
    const { gains } = plan(facts);
    expect(gains).toHaveLength(XP_RULES.HABIT.dailyCap);
  });

  it('le plafond tient compte des gains déjà enregistrés', () => {
    const existing: LedgerEvent[] = [
      {
        source: 'BRIEF_READ',
        key: 'b1',
        day: '2026-12-02',
        amount: 5,
        revoked: false,
      },
    ];
    const { gains } = plan(
      [
        { source: 'BRIEF_READ', key: 'b1', day: '2026-12-02' },
        { source: 'BRIEF_READ', key: 'b2', day: '2026-12-02' },
      ],
      existing,
    );
    expect(gains).toHaveLength(0);
  });

  it("pas de doublon : un gain déjà enregistré n'est pas recompté", () => {
    const existing: LedgerEvent[] = [
      {
        source: 'READING',
        key: 'r1',
        day: '2026-12-02',
        amount: 15,
        revoked: false,
      },
    ];
    const { gains, revoke } = plan(
      [{ source: 'READING', key: 'r1', day: '2026-12-02' }],
      existing,
    );
    expect(gains).toHaveLength(0);
    expect(revoke).toHaveLength(0);
  });

  it("une action annulée retire l'XP, et la revoir la rétablit", () => {
    const existing: LedgerEvent[] = [
      {
        source: 'HABIT',
        key: 'h1:2026-12-02',
        day: '2026-12-02',
        amount: 10,
        revoked: false,
      },
    ];
    expect(plan([], existing, start).revoke).toEqual([
      { source: 'HABIT', key: 'h1:2026-12-02' },
    ]);

    const revoked = [{ ...existing[0], revoked: true }];
    const { gains } = plan(
      [{ source: 'HABIT', key: 'h1:2026-12-02', day: '2026-12-02' }],
      revoked,
      start,
    );
    expect(gains).toHaveLength(1);
    expect(gains[0].restore).toBe(true);
  });

  it("rien n'est annulé hors de la fenêtre synchronisée", () => {
    const existing: LedgerEvent[] = [
      {
        source: 'WORKOUT',
        key: 'old',
        day: '2026-10-01',
        amount: 20,
        revoked: false,
      },
    ];
    expect(plan([], existing, '2026-11-01').revoke).toHaveLength(0);
  });

  it('multiplicateur de série sur les jours suivants, bonus aligné', () => {
    const existing: LedgerEvent[] = days('2026-12-01', 7).map((day) => ({
      source: 'CHECKIN' as const,
      key: day,
      day,
      amount: 5,
      revoked: false,
    }));
    const { gains } = plan(
      [{ source: 'WORKOUT', key: 'w', day: '2026-12-08', aligned: true }],
      existing,
      // Fenêtre après les check-ins : ils restent acquis.
      '2026-12-08',
    );
    expect(gains[0].multiplier).toBe(1.5);
    expect(gains[0].bonus).toBe(alignedBonus(20));
    expect(gains[0].amount).toBe(Math.round((20 + 4) * 1.5));
  });

  it("rattrapage de l'historique : ni série ni bonus", () => {
    const facts: XpFact[] = days('2026-10-01', 40).map((day) => ({
      source: 'READING' as const,
      key: day,
      day,
      aligned: true,
    }));
    const { gains } = plan(facts);
    expect(gains).toHaveLength(40);
    expect(gains.every((gain) => gain.backfill && gain.amount === 15)).toBe(
      true,
    );
  });

  it('une quête porte sa propre récompense, sans multiplicateur', () => {
    const { gains } = plan([
      { source: 'QUEST', key: 'q1', day: '2026-12-03', reward: 70 },
    ]);
    expect(gains[0].amount).toBe(70);
    expect(gains[0].multiplier).toBe(1);
  });
});

describe('quêtes', () => {
  const monday = '2026-11-30';
  const data = (
    facts: XpFact[],
    expenses: WeekData['expenses'] = [],
  ): WeekData => ({
    facts,
    activeDays: new Set(facts.map((f) => f.day)),
    expenses,
  });

  it('jours de lecture distincts', () => {
    const facts: XpFact[] = [
      { source: 'READING', key: 'a', day: '2026-11-30' },
      { source: 'READING', key: 'b', day: '2026-11-30' },
      { source: 'READING', key: 'c', day: '2026-12-02' },
    ];
    const state = questState(
      { metric: 'READING_DAYS', target: 3 },
      monday,
      '2026-12-02',
      data(facts),
    );
    expect(state).toMatchObject({ value: 2, done: false, failed: false });
  });

  it('zéro resto ce week-end : réussie après le week-end, ratée dès une dépense', () => {
    const clean = questState(
      { metric: 'NO_SPEND_WEEKEND', target: 1, scope: { category: 'food' } },
      monday,
      '2026-12-07',
      data([], [{ day: '2026-12-05', category: 'groceries' }]),
    );
    expect(clean.done).toBe(true);
    const spent = questState(
      { metric: 'NO_SPEND_WEEKEND', target: 1, scope: { category: 'food' } },
      monday,
      '2026-12-05',
      data([], [{ day: '2026-12-05', category: 'food' }]),
    );
    expect(spent).toMatchObject({ done: false, failed: true });
  });

  it("objectif réaliste : autour de l'habitude, jamais démesuré", () => {
    expect(targetRange('WORKOUTS', 0)).toEqual({ min: 2, max: 2 });
    expect(targetRange('WORKOUTS', 3)).toEqual({ min: 3, max: 5 });
    expect(clampTarget('WORKOUTS', 3, 12)).toBe(5);
    expect(clampTarget('READING_DAYS', 6, 10)).toBe(7);
    expect(questReward('WORKOUTS', 3)).toBe(85);
    expect(questReward('TASKS_DONE', 1)).toBe(40);
  });
});

describe('badges', () => {
  it('progression et obtention', () => {
    const list = badgeProgress({
      counts: { BOOK_FINISHED: 1, WORKOUT: 4 },
      meditation: 0,
      bestStreak: 8,
      questsDone: 0,
      level: 3,
    });
    const get = (key: string) => list.find((badge) => badge.key === key)!;
    expect(get('firstBook').earned).toBe(true);
    expect(get('tenWorkouts')).toMatchObject({ value: 4, earned: false });
    expect(get('streak7').earned).toBe(true);
    expect(get('streak30').earned).toBe(false);
  });
});
