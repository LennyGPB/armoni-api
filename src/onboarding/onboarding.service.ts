import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';

import { AiError } from '../ai/ai.js';
import { env } from '../config/env.js';
import {
  MODULE_KEYS,
  MODULES,
  readRoutinesSettings,
  type ModuleKey,
} from '../modules/registry.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { defaultDailyTimes, readRhythm } from '../profile/options.js';
import {
  isOnboardingStep,
  moduleOfStep,
  type OnboardingStep,
} from '../profile/steps.js';
import { PortraitService, type Portrait } from './portrait.service.js';
import { isProfileSection, ProfileService } from './profile.service.js';

/**
 * Onboarding : chaque écran est enregistré dès qu'on continue, avec l'étape suivante.
 * Si l'utilisateur quitte l'app, il reprend exactement là où il en était.
 */

const invalid = () => new BadRequestException('invalid');

/** Code HTTP par erreur IA : l'app affiche « Réessayer » dans tous les cas. */
export const AI_STATUS: Record<AiError['code'], number> = {
  timeout: HttpStatus.GATEWAY_TIMEOUT,
  rate_limited: HttpStatus.SERVICE_UNAVAILABLE,
  overloaded: HttpStatus.SERVICE_UNAVAILABLE,
  config: HttpStatus.SERVICE_UNAVAILABLE,
  refused: HttpStatus.BAD_GATEWAY,
  invalid_response: HttpStatus.BAD_GATEWAY,
  unknown: HttpStatus.BAD_GATEWAY,
};

@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profile: ProfileService,
    private readonly portrait: PortraitService,
  ) {}

  /** Tout ce qu'il faut pour reprendre l'onboarding (réponses déjà données préremplies). */
  async state(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        profile: true,
        modules: { select: { key: true, enabled: true, settings: true } },
      },
    });
    const profile = user.profile;
    const modules = MODULE_KEYS.filter((key) =>
      user.modules.some((m) => m.key === key && m.enabled),
    );
    const moduleAnswers: Partial<Record<ModuleKey, Record<string, unknown>>> =
      {};
    for (const row of user.modules) {
      if (row.key === 'ROUTINES') continue;
      const settings =
        typeof row.settings === 'object' &&
        row.settings !== null &&
        !Array.isArray(row.settings)
          ? (row.settings as Record<string, unknown>)
          : {};
      // Seulement les réponses aux questions connues (pas les réglages internes du module).
      const ids = MODULES[row.key].onboardingQuestions.map((q) => q.id);
      moduleAnswers[row.key] = Object.fromEntries(
        Object.entries(settings).filter(([id]) => ids.includes(id)),
      );
    }
    const routines = user.modules.find((m) => m.key === 'ROUTINES');
    const generated =
      profile?.aiSummary && profile.startTitle
        ? {
            aiSummary: profile.aiSummary,
            startTitle: profile.startTitle,
            suggestedHabits: readRoutinesSettings(routines?.settings)
              .suggestedHabits,
          }
        : null;

    let step: OnboardingStep = isOnboardingStep(profile?.onboardingStep)
      ? profile.onboardingStep
      : 'welcome';
    // Écran de révélation sans portrait (génération interrompue) : on relance la génération.
    if (step === 'reveal' && !generated) step = 'generate';

    return {
      step,
      identity: {
        identityTags: profile?.identityTags ?? [],
        identity: profile?.identity ?? null,
      },
      aspirations: profile?.aspirations ?? [],
      interests: profile?.interests ?? [],
      rhythm: readRhythm(profile?.rhythm),
      tone: profile?.tone ?? 'BUDDY',
      modules,
      moduleAnswers,
      generated,
    };
  }

  /** Enregistre un écran (section du profil, modules ou questions d'un module) puis l'étape suivante. */
  async saveStep(
    userId: string,
    step: string,
    data: unknown,
    nextStep: string,
  ): Promise<void> {
    if (!isOnboardingStep(nextStep)) throw invalid();
    let saved = true;
    const moduleStep = moduleOfStep(step);
    if (isProfileSection(step)) {
      saved = await this.profile.saveSection(userId, step, data);
    } else if (step === 'identityDetail') {
      // « Dis-m'en plus » : même section que les puces d'identité.
      saved = await this.profile.saveSection(userId, 'identity', data);
    } else if (step === 'modules') {
      saved = await this.profile.saveEnabledModules(userId, data);
    } else if (moduleStep) {
      // Toutes les réponses du module sont renvoyées à chaque écran.
      saved = await this.profile.saveModuleAnswers(
        userId,
        moduleStep.key,
        data,
      );
    } else if (step !== 'welcome') {
      throw invalid();
    }
    if (!saved) throw invalid();
    await this.profile.saveOnboardingStep(userId, nextStep);
  }

  /** Mémorise l'étape affichée (bouton Retour), sans rien enregistrer d'autre. */
  async goTo(userId: string, step: string): Promise<void> {
    if (!isOnboardingStep(step)) throw invalid();
    await this.profile.saveOnboardingStep(userId, step);
  }

  async generate(userId: string): Promise<Portrait> {
    // Plafond de coût : quelques portraits par jour suffisent largement.
    if (
      (await this.portrait.recentCalls(userId)) >= env().AI_PROFILE_DAILY_LIMIT
    ) {
      throw new HttpException('daily_limit', HttpStatus.TOO_MANY_REQUESTS);
    }
    try {
      const portrait = await this.portrait.generate(userId);
      // Régénération depuis le profil : l'onboarding est fini, pas d'étape à mémoriser.
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { onboardedAt: true },
      });
      if (!user?.onboardedAt)
        await this.profile.saveOnboardingStep(userId, 'reveal');
      return portrait;
    } catch (error) {
      if (error instanceof AiError) {
        throw new HttpException(error.code, AI_STATUS[error.code]);
      }
      throw error;
    }
  }

  /** « C'est parti » : habitudes gardées, onboardedAt, heures du brief et du check-in. */
  async finish(userId: string, keptHabits: string[]): Promise<void> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: { aiSummary: true, rhythm: true },
    });
    if (!profile?.aiSummary) throw invalid();
    if (!(await this.profile.keepSuggestedHabits(userId, keptHabits))) {
      throw invalid();
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { onboardedAt: new Date() },
      }),
      this.prisma.userProfile.update({
        where: { userId },
        data: {
          onboardingStep: null,
          ...defaultDailyTimes(readRhythm(profile.rhythm).chronotype),
        },
      }),
    ]);
  }
}
