import { describe, expect, it } from 'vitest';

import { normalizeToolCalls } from './parse.js';
import { proposedActionSchema, proposedActionsSchema } from './schemas.js';

const now = new Date('2026-11-25T09:00:00Z');
const ctx = {
  now,
  timeZone: 'Europe/Paris',
  locale: 'fr',
  t: (key: string, values: Record<string, string | number>) =>
    `${key}:${JSON.stringify(values)}`,
};

const validExpense = {
  id: 'a1',
  summary: '',
  tool: 'logExpense',
  args: {
    amount: 12,
    currency: 'eur',
    category: 'food',
    label: 'café',
    date: '2026-11-25',
  },
} as const;

describe('proposedActionSchema', () => {
  it('accepte une action valide, normalise la devise et ajoute le module', () => {
    const parsed = proposedActionSchema.parse(validExpense);
    expect(parsed.module).toBe('BUDGET');
    expect(parsed.tool === 'logExpense' && parsed.args.currency).toBe('EUR');
  });

  it('refuse un montant négatif ou nul, une date invalide, une catégorie inconnue', () => {
    expect(
      proposedActionSchema.safeParse({
        ...validExpense,
        args: { ...validExpense.args, amount: 0 },
      }).success,
    ).toBe(false);
    expect(
      proposedActionSchema.safeParse({
        ...validExpense,
        args: { ...validExpense.args, date: '2026-02-30' },
      }).success,
    ).toBe(false);
    expect(
      proposedActionSchema.safeParse({
        ...validExpense,
        args: { ...validExpense.args, category: 'casino' },
      }).success,
    ).toBe(false);
  });

  it('refuse un outil inconnu et les champs requis vides', () => {
    expect(
      proposedActionSchema.safeParse({
        ...validExpense,
        tool: 'deleteEverything',
      }).success,
    ).toBe(false);
    expect(
      proposedActionSchema.safeParse({
        id: 'a1',
        summary: '',
        tool: 'createTask',
        args: { title: '   ', date: null, time: null, priority: null },
      }).success,
    ).toBe(false);
  });

  it("ignore un module envoyé par le client (il est déduit de l'outil)", () => {
    const parsed = proposedActionSchema.parse({
      ...validExpense,
      module: 'TRAVEL',
    });
    expect(parsed.module).toBe('BUDGET');
  });

  it('valide une heure au format HH:mm', () => {
    const task = {
      id: 'a1',
      summary: '',
      tool: 'createTask',
      args: {
        title: 'Appeler',
        date: '2026-11-28',
        time: '25:00',
        priority: null,
      },
    };
    expect(proposedActionSchema.safeParse(task).success).toBe(false);
    expect(
      proposedActionSchema.safeParse({
        ...task,
        args: { ...task.args, time: '09:30' },
      }).success,
    ).toBe(true);
  });

  it("limite le nombre d'actions", () => {
    const many = Array.from({ length: 26 }, (_, i) => ({
      ...validExpense,
      id: `a${i}`,
    }));
    expect(proposedActionsSchema.safeParse(many).success).toBe(false);
  });
});

describe('suggestProfileUpdate', () => {
  const base = { id: 'a1', summary: '', tool: 'suggestProfileUpdate' } as const;
  it('accepte une valeur libre pour les aspirations et une clé pour le rythme', () => {
    expect(
      proposedActionSchema.safeParse({
        ...base,
        args: {
          field: 'aspirations',
          value: 'plus patient',
          reason: 'dit-il',
          suggestionId: null,
        },
      }).success,
    ).toBe(true);
    expect(
      proposedActionSchema.safeParse({
        ...base,
        args: {
          field: 'chronotype',
          value: 'early',
          reason: '5h',
          suggestionId: 's1',
        },
      }).success,
    ).toBe(true);
  });

  it('refuse une valeur de rythme inconnue et un champ hors liste (ton)', () => {
    expect(
      proposedActionSchema.safeParse({
        ...base,
        args: {
          field: 'chronotype',
          value: 'midi',
          reason: 'x',
          suggestionId: null,
        },
      }).success,
    ).toBe(false);
    expect(
      proposedActionSchema.safeParse({
        ...base,
        args: {
          field: 'tone',
          value: 'COACH',
          reason: 'x',
          suggestionId: null,
        },
      }).success,
    ).toBe(false);
  });
});

describe('normalizeToolCalls', () => {
  it('résout les dates, applique les défauts et écarte les appels invalides', () => {
    const { actions, dropped } = normalizeToolCalls(
      [
        {
          toolName: 'logExpense',
          input: {
            amount: 12.499,
            currency: '€',
            category: 'food',
            label: 'café',
            when: null,
          },
        },
        {
          toolName: 'createTask',
          input: {
            title: 'Appeler maman',
            when: {
              day: null,
              inDays: null,
              inWeeks: null,
              weekday: 'saturday',
              weekOffset: null,
              date: null,
              time: null,
              partOfDay: null,
            },
            priority: null,
          },
        },
        {
          toolName: 'logWorkout',
          input: { activity: 'course', durationMin: -5, details: null },
        },
        { toolName: 'unknownTool', input: {} },
        {
          toolName: 'logExpense',
          input: { amount: 'douze', category: 'food', label: 'x' },
        },
      ],
      ctx,
    );

    expect(dropped).toBe(2);
    expect(actions.map((a) => a.tool)).toEqual([
      'logExpense',
      'createTask',
      'logWorkout',
    ]);
    const [expense, task, workout] = actions;
    expect(expense.tool === 'logExpense' && expense.args).toMatchObject({
      amount: 12.5,
      currency: 'EUR',
      date: '2026-11-25',
    });
    expect(task.tool === 'createTask' && task.args.date).toBe('2026-11-28');
    // Durée hors bornes → null plutôt qu'une valeur inventée.
    expect(
      workout.tool === 'logWorkout' && workout.args.durationMin,
    ).toBeNull();
    expect(expense.summary).toContain('logExpense');
  });

  it('écarte les outils des modules désactivés et applique la devise du module Budget', () => {
    const { actions, dropped } = normalizeToolCalls(
      [
        { toolName: 'logWorkout', input: { activity: 'yoga' } },
        {
          toolName: 'logExpense',
          input: { amount: 5, category: 'food', label: 'café' },
        },
      ],
      {
        ...ctx,
        allowedTools: new Set(['logExpense'] as const),
        defaultCurrency: 'CHF',
      },
    );
    expect(dropped).toBe(1);
    expect(actions[0].tool === 'logExpense' && actions[0].args.currency).toBe(
      'CHF',
    );
  });

  it('accepte les champs facultatifs absents (sortie non stricte du modèle)', () => {
    const { actions } = normalizeToolCalls(
      [{ toolName: 'addShoppingItem', input: { name: 'lait' } }],
      ctx,
    );
    expect(actions[0]).toMatchObject({
      tool: 'addShoppingItem',
      module: 'FOOD',
      args: { name: 'lait', quantity: null },
    });
  });
});
