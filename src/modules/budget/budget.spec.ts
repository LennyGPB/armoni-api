import { describe, expect, it } from 'vitest';

import {
  envelopeStatus,
  roundSuggestion,
  suggestEnvelopes,
} from './envelopes.js';
import { merchantKey } from './merchant.js';
import { convertMinor, formatMoney, toMinor } from './money.js';
import { periodRange, previousRange, shiftMonth } from './periods.js';
import { savingsProgress } from './savings.js';
import {
  chargeDay,
  detectRecurring,
  dueChargeMonths,
} from './subscriptions.js';
import { change, periodTotals, type ExpenseLine } from './totals.js';

const line = (
  id: string,
  date: string,
  euros: number,
  category: ExpenseLine['category'] = 'food',
  label = 'café',
  kind: ExpenseLine['kind'] = 'EXPENSE',
): ExpenseLine => ({
  id,
  date,
  kind,
  mainMinor: toMinor(euros),
  category,
  label,
});

describe('argent', () => {
  it('additionne en centimes et convertit au taux', () => {
    expect(toMinor(12.5) + toMinor(0.1) + toMinor(0.2)).toBe(1280);
    expect(convertMinor(1000, 0.92)).toBe(920);
  });

  it('formate selon la langue', () => {
    expect(formatMoney(1250, 'EUR', 'fr')).toMatch(/12,50\s€/);
    expect(formatMoney(1200, 'EUR', 'fr')).toMatch(/^12\s€$/);
  });
});

describe('périodes', () => {
  it('semaine du lundi au dimanche, mois civil, et période précédente', () => {
    expect(periodRange('WEEK', '2026-12-02')).toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
    });
    expect(periodRange('MONTH', '2026-02-10')).toEqual({
      from: '2026-02-01',
      to: '2026-02-28',
    });
    expect(previousRange('MONTH', '2026-01-15')).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('totaux', () => {
  it('déduit les remboursements et classe les catégories', () => {
    const totals = periodTotals(
      [
        line('1', '2026-12-01', 12),
        line('2', '2026-12-01', 45, 'groceries', 'carrefour'),
        line('3', '2026-12-02', 20, 'food', 'karim', 'REFUND'),
        line('4', '2026-11-20', 99),
      ],
      periodRange('WEEK', '2026-12-02'),
    );
    expect(totals.total).toBe(3700);
    expect(totals.byCategory.map((c) => c.category)).toEqual(['groceries']);
    expect(totals.top[0].label).toBe('carrefour');
  });

  it('compare à la période précédente', () => {
    expect(change(9000, 10000)).toBe(-10);
    expect(change(100, 0)).toBeNull();
  });
});

describe('enveloppes', () => {
  it('alerte douce à 80 % et au dépassement', () => {
    expect(envelopeStatus(19000, 25000).level).toBe('ok');
    expect(envelopeStatus(20000, 25000).level).toBe('warning');
    expect(envelopeStatus(26000, 25000)).toMatchObject({
      level: 'over',
      left: -1000,
    });
  });

  it('propose une enveloppe après 3 semaines de dépenses', () => {
    const history = [
      line('a', '2026-11-23', 180, 'food'),
      line('b', '2026-11-16', 210, 'groceries'),
      line('c', '2026-11-09', 205, 'food'),
    ];
    const suggestions = suggestEnvelopes(history, '2026-12-02');
    expect(suggestions[0]).toEqual({
      period: 'WEEK',
      category: null,
      amount: 20000,
    });
    expect(suggestions[1]?.category).toBe('food');
    expect(suggestEnvelopes(history.slice(0, 2), '2026-12-02')).toEqual([]);
    expect(roundSuggestion(4320)).toBe(4500);
  });
});

describe('abonnements', () => {
  it('prélève au bon jour, y compris les mois courts', () => {
    expect(chargeDay('2026-02', 31)).toBe('2026-02-28');
    expect(dueChargeMonths('2026-10', 5, '2026-12-02')).toEqual([
      '2026-10',
      '2026-11',
    ]);
    expect(dueChargeMonths('2026-10', 1, '2026-12-02')).toEqual([
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
  });

  it('repère une dépense qui revient chaque mois', () => {
    const lines = [
      line('1', '2026-09-05', 13.49, 'leisure', 'Netflix.com'),
      line('2', '2026-10-05', 13.49, 'leisure', 'Netflix'),
      line('3', '2026-11-05', 13.49, 'leisure', 'netflix'),
      line('4', '2026-11-12', 4, 'food', 'café'),
    ];
    expect(detectRecurring(lines)).toEqual([
      {
        key: 'netflix',
        label: 'netflix',
        amount: 1349,
        dayOfMonth: 5,
        months: 3,
      },
    ]);
    expect(detectRecurring(lines, ['netflix'])).toEqual([]);
  });
});

describe('épargne', () => {
  it("calcule le rythme nécessaire jusqu'à l'échéance", () => {
    const progress = savingsProgress(30000, 150000, '2027-06-30', '2026-12-02');
    expect(progress.monthsLeft).toBe(7);
    expect(progress.perMonth).toBe(17200); // 1 200 € / 7 mois → 172 €
    expect(savingsProgress(150000, 150000, null, '2026-12-02')).toMatchObject({
      ratio: 1,
      perMonth: null,
    });
  });
});

describe('mémoire des commerçants', () => {
  it('retient le nom du commerçant', () => {
    expect(merchantKey('Courses chez Carrefour City')).toBe('carrefour');
    expect(merchantKey('café')).toBeNull();
    expect(merchantKey('Carrefour City')).toBe('carrefour');
  });
});
