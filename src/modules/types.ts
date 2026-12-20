import type { Prisma } from '../generated/prisma/client.js';
import type { Locale } from '../common/locale.js';
import type { ModuleAction, ProposedAction } from '../dump/schemas.js';

import type { ModuleKey } from './keys.js';

/**
 * Contrat SERVEUR d'un module (repris de fluid-web/src/modules/types.ts).
 * La partie partagée client / serveur (nom, couleur, icône, questions, routes) est dans `registry.ts`.
 */

export type ModuleContext = {
  userId: string;
  locale: Locale;
  timeZone: string;
};

export type DumpExecuteContext = ModuleContext & { dumpId: string; now: Date };

/** Exécution d'un outil du dump, au moment où l'utilisateur valide. */
export type ModuleDumpTool<A extends ModuleAction> = {
  /** Avant la transaction (appels réseau autorisés), ex. retrouver le livre dans le catalogue. */
  prepare?: (ctx: ModuleContext, action: A) => Promise<A>;
  /** Dans la transaction de validation : écritures en base uniquement. */
  execute: (
    tx: Prisma.TransactionClient,
    ctx: DumpExecuteContext,
    action: A,
  ) => Promise<void>;
  /** Après la transaction : suites calculées à partir de ce qui vient d'être écrit. */
  after?: (ctx: ModuleContext) => Promise<void>;
};

export type ModuleDumpTools = {
  [T in ModuleAction['tool']]?: ModuleDumpTool<
    Extract<ModuleAction, { tool: T }>
  >;
};

/** Faits d'un module pour le brief : données brutes (pas de texte rédigé), sérialisables. */
export type BriefSectionFacts = Record<
  string,
  string | number | boolean | null
>;

/**
 * Partie d'un module dans le brief du matin : des FAITS typés, jamais du texte.
 * L'IA rédige à partir de ces faits et n'a pas le droit d'en inventer d'autres.
 */
export type BriefSection = {
  module: ModuleKey;
  /** Plus haut = plus important (ordre dans les faits envoyés à l'IA). */
  priority: number;
  facts: BriefSectionFacts;
};

/** Contexte du brief : le jour LOCAL concerné (`YYYY-MM-DD`). */
export type BriefContext = ModuleContext & { date: string };

/** Ce qu'un module montre sur l'écran final de l'onboarding (ex. les premières recos). */
export type OnboardingHighlight = {
  module: ModuleKey;
  /** Titre de la rangée, déjà traduit. */
  title: string;
  items: {
    title: string;
    subtitle: string | null;
    image: string | null;
    detail: string;
  }[];
};

export type ModuleServerDefinition = {
  key: ModuleKey;
  /** Exécution des outils du module dans le dump. */
  dumpTools?: ModuleDumpTools;
  /** À l'analyse d'un dump : compléter / ajouter des actions (ex. livre retrouvé, carte d'ajout). */
  enrichDump?: (
    ctx: ModuleContext,
    actions: ProposedAction[],
  ) => Promise<ProposedAction[]>;
  /** Partie du brief du matin (faits du module pour ce jour local), ou null si rien à dire. */
  briefSection?: (ctx: BriefContext) => Promise<BriefSection | null>;
  /** Pendant la génération du portrait (en parallèle), si le module est actif : préparer ses données
   *  et renvoyer un temps fort pour l'écran final (ex. Lecture : import des livres aimés + recos). */
  onOnboardingGenerate?: (
    ctx: ModuleContext,
  ) => Promise<OnboardingHighlight | null>;
  /** Fin d'onboarding (« C'est parti »), si le module est actif. Doit être idempotent. */
  onOnboardingComplete?: (ctx: ModuleContext) => Promise<void>;
};
