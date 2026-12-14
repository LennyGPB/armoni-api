import { describe, expect, it } from 'vitest';

import { limitHighlights } from '../ai/ai.js';
import { moduleAnswersSchema } from '../modules/registry.js';
import { buildSteps, isOnboardingStep, moduleOfStep } from './steps.js';

describe('étapes', () => {
  it('ajoute les écrans des modules choisis, dans l’ordre du registre', () => {
    const steps = buildSteps(['SPORT', 'ROUTINES']);
    expect(steps.slice(8, 10)).toEqual(['module:SPORT:0', 'module:SPORT:1']);
    expect(steps.at(-1)).toBe('reveal');
  });

  it('refuse les étapes inconnues et les écrans inexistants', () => {
    expect(isOnboardingStep('admin')).toBe(false);
    expect(moduleOfStep('module:SPORT:7')).toBeNull();
    expect(moduleOfStep('module:FOOD:2')).toEqual({ key: 'FOOD', screen: 2 });
  });
});

describe('réponses des modules', () => {
  it('refuse une clé inconnue et une option hors liste', () => {
    const schema = moduleAnswersSchema('SPORT');
    expect(schema.safeParse({ level: 'beginner' }).success).toBe(true);
    expect(schema.safeParse({ level: 'god' }).success).toBe(false);
    expect(schema.safeParse({ hack: 1 }).success).toBe(false);
  });
});

describe('mises en avant', () => {
  it('garde au plus N marqueurs et retire les orphelins', () => {
    expect(limitHighlights('**a** **b** **c**', 2)).toBe('**a** **b** c');
    expect(limitHighlights('**a** et *b', 5)).toBe('**a** et b');
  });
});
