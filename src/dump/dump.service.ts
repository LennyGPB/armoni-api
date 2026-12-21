import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';

import { classifyAiError } from '../ai/ai.js';
import { recordAiCall } from '../ai/calls.js';
import { getUserContext } from '../ai/context.js';
import { isLocale } from '../common/locale.js';
import { rememberTimeZone } from '../common/time-zone.js';
import type { Prisma } from '../generated/prisma/client.js';
import { MODULE_SERVER, moduleToolFor } from '../modules/registry.server.js';
import { AI_STATUS } from '../onboarding/onboarding.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { applyProfileSuggestion } from '../profile/apply.js';
import { actionToItem } from './items.js';
import {
  runDump,
  summarizeActions,
  summaryTranslator,
  type ModuleSuggestion,
} from './run.js';
import { historyText, PHOTO_DAILY_LIMIT, type DumpSource } from './source.js';
import { summarizeAction } from './summary.js';
import {
  isModuleAction,
  isSuggestionAction,
  proposedActionSchema,
  proposedActionsSchema,
  TOOL_META,
  type ItemAction,
  type ModuleAction,
  type ProposedAction,
  type SuggestionAction,
} from './schemas.js';
import { getAccess } from '../premium/access.js';
import { premiumRequired } from '../premium/premium.interceptor.js';

/**
 * Le dump (miroir de fluid-web/src/lib/actions/dump.ts) : l'IA PROPOSE (create),
 * l'utilisateur VALIDE, le serveur EXÉCUTE (confirm). Tout est revalidé ici, limité à l'utilisateur.
 */

const RATE_LIMIT_PER_HOUR = 30;

export type CreateDumpResult = {
  dumpId: string;
  actions: ProposedAction[];
  dropped: number;
  moduleSuggestions: ModuleSuggestion[];
};

/** Sortie brute du modèle (contenu inconnu) → JSON sérialisable pour Prisma. */
function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

@Injectable()
export class DumpService {
  private readonly logger = new Logger(DumpService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    source: DumpSource,
    timeZone?: string,
  ): Promise<CreateDumpResult> {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await this.prisma.dump.count({
      where: { userId, createdAt: { gte: since } },
    });
    if (recent >= RATE_LIMIT_PER_HOUR) {
      throw new HttpException('quota', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (source.photo) {
      if (!(await getAccess(userId)).premium) throw premiumRequired();
      const photos = await this.prisma.dump.count({
        where: {
          userId,
          inputType: 'PHOTO',
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      });
      if (photos >= PHOTO_DAILY_LIMIT)
        throw new HttpException('photo_quota', HttpStatus.TOO_MANY_REQUESTS);
    }

    await rememberTimeZone(userId, timeZone);
    const context = await getUserContext(userId);
    const { locale } = context;

    // L'entrée est enregistrée AVANT l'appel IA : elle n'est jamais perdue, même en cas d'échec.
    // La photo, elle, n'est jamais gardée.
    const dump = await this.prisma.dump.create({
      data: {
        userId,
        input: historyText(source),
        inputType: source.photo ? 'PHOTO' : 'TEXT',
        status: 'PENDING',
      },
      select: { id: true },
    });

    let result: Awaited<ReturnType<typeof runDump>>;
    try {
      result = await runDump({
        ...source,
        locale,
        timeZone: context.timeZone,
        context,
      });
    } catch (error) {
      const aiError = classifyAiError(error);
      this.logger.error(`échec de l'analyse (${aiError.code})`);
      const aiCallId = await recordAiCall({
        userId,
        kind: 'DUMP',
        error: aiError,
      });
      await this.prisma.dump.update({
        where: { id: dump.id },
        data: {
          status: 'FAILED',
          aiCallId,
          error: `${aiError.code}: ${aiError.message}`.slice(0, 1000),
        },
      });
      throw new HttpException(aiError.code, AI_STATUS[aiError.code]);
    }

    const aiCallId = await recordAiCall({
      userId,
      kind: 'DUMP',
      usage: result.usage,
    });

    // Modules actifs : complètent les actions (ex. Lecture : livre retrouvé, carte d'ajout).
    let enriched = result.actions;
    const moduleContext = { userId, locale, timeZone: context.timeZone };
    for (const key of context.enabledModules) {
      const enrich = MODULE_SERVER[key]?.enrichDump;
      if (!enrich) continue;
      try {
        enriched = await enrich(moduleContext, enriched);
      } catch {
        this.logger.warn(`enrichissement ${key} impossible`);
      }
    }
    if (enriched !== result.actions)
      enriched = summarizeActions(enriched, locale);

    // Suggestions de profil enregistrées tout de suite (PENDING) : visibles dans le profil
    // même si le dump n'est pas validé.
    const actions = await Promise.all(
      enriched.map(async (action): Promise<ProposedAction> => {
        if (!isSuggestionAction(action)) return action;
        const suggestion = await this.prisma.profileSuggestion.create({
          data: {
            userId,
            field: action.args.field,
            proposedValue: action.args.value,
            reason: action.args.reason,
            sourceDumpId: dump.id,
          },
          select: { id: true },
        });
        return {
          ...action,
          args: { ...action.args, suggestionId: suggestion.id },
        };
      }),
    );

    await this.prisma.dump.update({
      where: { id: dump.id },
      data: {
        proposedActions: toJson(actions),
        rawOutput: toJson(result.raw),
        aiCallId,
        // Rien à ranger : le dump est clos d'office.
        status: actions.length > 0 ? 'PENDING' : 'CANCELLED',
      },
    });
    return {
      dumpId: dump.id,
      actions,
      dropped: result.dropped,
      moduleSuggestions: result.moduleSuggestions,
    };
  }

  async confirm(
    userId: string,
    dumpId: string,
    rawActions: unknown,
  ): Promise<{ count: number; profileUpdates: number }> {
    const parsed = proposedActionsSchema.min(1).safeParse(rawActions);
    if (!parsed.success) throw new BadRequestException('invalid_actions');

    const dump = await this.prisma.dump.findFirst({
      where: { id: dumpId, userId },
      select: {
        id: true,
        status: true,
        suggestions: { where: { status: 'PENDING' }, select: { id: true } },
      },
    });
    if (!dump || dump.status !== 'PENDING')
      throw new NotFoundException('not_found');

    const itemActions = parsed.data.filter(
      (action): action is ItemAction =>
        !isSuggestionAction(action) && !isModuleAction(action),
    );
    // Une note ne remplit jamais un module verrouillé.
    const { locked } = await getAccess(userId);
    const moduleActions = parsed.data
      .filter(isModuleAction)
      .filter((action) => {
        const key = TOOL_META[action.tool].module;
        return key === null || !locked.has(key);
      });
    const accepted = parsed.data.filter(isSuggestionAction);
    // Une suggestion ne peut être acceptée que si elle appartient à ce dump et est encore en attente.
    const pendingIds = new Set(dump.suggestions.map((s) => s.id));
    if (
      accepted.some(
        (a) => !a.args.suggestionId || !pendingIds.has(a.args.suggestionId),
      )
    ) {
      throw new BadRequestException('invalid_actions');
    }
    const acceptedIds = new Set(accepted.map((a) => a.args.suggestionId));
    const dismissedIds = [...pendingIds].filter((id) => !acceptedIds.has(id));

    const { locale, timeZone } = await getUserContext(userId);
    const moduleContext = { userId, locale, timeZone };

    // Avant la transaction (appels réseau permis), UNE action après l'autre : deux actions sur un
    // même nouveau livre retrouvent ainsi la même fiche au lieu d'en créer deux.
    const prepared: {
      action: ModuleAction;
      tool: NonNullable<ReturnType<typeof moduleToolFor>>;
    }[] = [];
    for (const action of moduleActions) {
      const tool = moduleToolFor(action);
      if (!tool) continue;
      prepared.push({
        action: tool.prepare
          ? await tool.prepare(moduleContext, action)
          : action,
        tool,
      });
    }

    const items = itemActions.map((action) => ({
      ...actionToItem(action, timeZone),
      userId,
      sourceDumpId: dump.id,
    }));

    try {
      await this.prisma.$transaction(
        async (tx) => {
          // Garde contre la double validation (double tap).
          const { count } = await tx.dump.updateMany({
            where: { id: dump.id, userId, status: 'PENDING' },
            data: { status: 'CONFIRMED' },
          });
          if (count !== 1) throw new Error('dump_not_pending');
          if (items.length > 0) await tx.item.createMany({ data: items });
          const executeContext = {
            ...moduleContext,
            dumpId: dump.id,
            now: new Date(),
          };
          for (const { action, tool } of prepared) {
            await tool.execute(tx, executeContext, action);
          }
          for (const action of accepted)
            await acceptSuggestion(tx, userId, action);
          if (dismissedIds.length > 0) {
            await tx.profileSuggestion.updateMany({
              where: { id: { in: dismissedIds }, userId },
              data: { status: 'DISMISSED' },
            });
          }
        },
        { timeout: 15_000 },
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'dump_not_pending') {
        throw new NotFoundException('not_found');
      }
      throw error;
    }

    for (const after of new Set(prepared.map(({ tool }) => tool.after)))
      await after?.(moduleContext).catch(() =>
        this.logger.warn('suite du dump impossible'),
      );

    return {
      count: items.length + prepared.length,
      profileUpdates: accepted.length,
    };
  }

  /**
   * Revalide une action corrigée dans l'écran de validation et recalcule son résumé.
   * Le serveur reste la seule source de vérité (aucune copie des schémas dans l'app).
   */
  async check(
    userId: string,
    raw: unknown,
  ): Promise<
    { ok: true; action: ProposedAction } | { ok: false; fields: string[] }
  > {
    const parsed = proposedActionSchema.safeParse(raw);
    if (!parsed.success) {
      const fields = parsed.error.issues
        .filter((issue) => issue.path[0] === 'args' && issue.path.length > 1)
        .map((issue) => String(issue.path[1]));
      return { ok: false, fields: [...new Set(fields)] };
    }
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { locale: true },
    });
    const locale = isLocale(user.locale) ? user.locale : 'fr';
    const action = parsed.data;
    return {
      ok: true,
      action: {
        ...action,
        summary: summarizeAction(action, summaryTranslator(locale), locale),
      },
    };
  }

  /** Les suggestions de profil restent en attente : elles se gèrent depuis le profil. */
  async cancel(userId: string, dumpId: string): Promise<void> {
    const { count } = await this.prisma.dump.updateMany({
      where: { id: dumpId, userId, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    if (count !== 1) throw new NotFoundException('not_found');
  }
}

/** Suggestion gardée dans l'écran de validation : on applique la valeur (éventuellement corrigée). */
async function acceptSuggestion(
  tx: Prisma.TransactionClient,
  userId: string,
  action: SuggestionAction,
) {
  const { suggestionId, field, value } = action.args;
  if (!suggestionId) return;
  await applyProfileSuggestion(tx, userId, field, value);
  await tx.profileSuggestion.update({
    where: { id: suggestionId },
    data: { status: 'ACCEPTED', proposedValue: value },
  });
}
