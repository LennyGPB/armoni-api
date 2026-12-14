import { MODULE_KEYS, MODULES, type ModuleKey } from '../modules/registry.js';

/**
 * Étapes de l'onboarding (miroir de fluid-web/src/lib/profile/steps.ts).
 * Les écrans de questions dépendent des modules activés : on stocke une clé d'étape.
 */
export type ModuleStep = `module:${ModuleKey}:${number}`;

export type OnboardingStep =
  | 'welcome'
  | 'identity'
  | 'identityDetail'
  | 'aspirations'
  | 'interests'
  | 'rhythm'
  | 'tone'
  | 'modules'
  | ModuleStep
  | 'generate'
  | 'reveal';

const STEP_RE = new RegExp(
  `^(welcome|identity|identityDetail|aspirations|interests|rhythm|tone|modules|generate|reveal|module:(${MODULE_KEYS.join('|')}):\\d)$`,
);

export function isOnboardingStep(value: unknown): value is OnboardingStep {
  return typeof value === 'string' && STEP_RE.test(value);
}

export function buildSteps(
  enabledModules: readonly ModuleKey[],
): OnboardingStep[] {
  const moduleSteps = MODULE_KEYS.filter((key) =>
    enabledModules.includes(key),
  ).flatMap((key) =>
    MODULES[key].screens.map(
      (_, index): OnboardingStep => `module:${key}:${index}`,
    ),
  );
  return [
    'welcome',
    'identity',
    'identityDetail',
    'aspirations',
    'interests',
    'rhythm',
    'tone',
    'modules',
    ...moduleSteps,
    'generate',
    'reveal',
  ];
}

/** "module:FOOD:1" → { key: "FOOD", screen: 1 } (écran existant uniquement). */
export function moduleOfStep(
  step: string,
): { key: ModuleKey; screen: number } | null {
  const match = /^module:([A-Z]+):(\d)$/.exec(step);
  if (!match) return null;
  const key = MODULE_KEYS.find((k) => k === match[1]);
  const screen = Number(match[2]);
  return key && screen < MODULES[key].screens.length ? { key, screen } : null;
}
