import { describe, expect, it } from 'vitest';

import { MODULE_KEYS } from '../modules/keys.js';
import {
  accessFor,
  ENTITLEMENT,
  FREE_MODULES,
  moduleOfPath,
  readSubscriber,
} from './plan.js';

describe('découpage gratuit / Premium', () => {
  it('abonné : rien de verrouillé', () => {
    expect(accessFor(true, false).locked.size).toBe(0);
  });
  it('gratuit : seuls les modules gratuits sont ouverts', () => {
    const { locked } = accessFor(false, false);
    expect(MODULE_KEYS.filter((key) => !locked.has(key)).sort()).toEqual(
      [...FREE_MODULES].sort(),
    );
  });
  it("l'abonnement de l'autre ouvre ce qui se partage, rien de plus", () => {
    const { premium, locked } = accessFor(false, true);
    expect(premium).toBe(false);
    expect(locked.has('COUPLE')).toBe(false);
    expect(locked.has('FOOD')).toBe(false);
    expect(locked.has('BUDGET')).toBe(true);
  });
});

describe('module d’une route', () => {
  it.each([
    ['/views/budget', 'BUDGET'],
    ['/views/budget/month/2026-12', 'BUDGET'],
    ['/budget/incomes', 'BUDGET'],
    ['/rpc/sport/generatePlanAction', 'SPORT'],
    ['/views/pets', 'PETS'],
    ['/rpc/couple/inviteAction', 'COUPLE'],
    ['/rpc/couple/joinAction', null],
    ['/Views/Budget', 'BUDGET'],
    ['/rpc/%62udget/saveExpense', 'BUDGET'],
    ['/me/modules/BUDGET', null],
    ['/views/cards', null],
    ['/home', null],
  ])('%s → %s', (path, key) => expect(moduleOfPath(path)).toBe(key));
});

describe('réponse de RevenueCat', () => {
  const now = new Date('2026-12-21T12:00:00Z');
  const read = (entitlement: {
    expires_date: string | null;
    grace_period_expires_date?: string | null;
  }) => readSubscriber({ entitlements: { [ENTITLEMENT]: entitlement } }, now);

  it('jamais abonné, ou autre accès', () => {
    expect(readSubscriber({}, now).active).toBe(false);
    expect(
      readSubscriber({ entitlements: { autre: { expires_date: null } } }, now)
        .active,
    ).toBe(false);
  });
  it('en cours, échu, à vie', () => {
    expect(read({ expires_date: '2027-01-21T12:00:00Z' }).active).toBe(true);
    expect(read({ expires_date: '2026-12-20T12:00:00Z' }).active).toBe(false);
    expect(read({ expires_date: null }).active).toBe(true);
  });
  it('le délai de grâce prolonge', () => {
    expect(
      read({
        expires_date: '2026-12-20T12:00:00Z',
        grace_period_expires_date: '2026-12-25T12:00:00Z',
      }).active,
    ).toBe(true);
  });
});
