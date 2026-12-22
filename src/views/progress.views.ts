import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { dbDateToDay, shiftDay } from '../daily/day.js';
import { JOKERS_PER_MONTH } from '../modules/routines/types.js';
import { BADGES } from '../progress/badges.js';
import { levelInfo, tierFor } from '../progress/level.js';
import { streakMultiplier } from '../progress/rules.js';
import {
  ensureTitles,
  ensureWeekQuests,
  getQuestDetail,
  recentXp,
  syncProgress,
} from '../progress/service.js';
import { ACCENTS } from '../progress/themes.js';

const idSchema = z.string().min(1).max(40);

/**
 * Progression : niveau et titre, quêtes de la semaine, série et jokers, badges, XP des 7 jours.
 * Retours d'XP : /rpc/progress/pullXpFeedbackAction puis markXpSeenAction.
 */
@Controller('views/progress')
export class ProgressViews {
  @Get()
  async page(@CurrentUserId() userId: string) {
    const [sync, quests, titles, history] = await Promise.all([
      syncProgress(userId),
      ensureWeekQuests(userId),
      ensureTitles(userId),
      recentXp(userId, 200),
    ]);
    const { clock, streak } = sync;
    const info = levelInfo(sync.xp, sync.level);
    const tier = tierFor(info.level);
    const week = Array.from({ length: 7 }, (_, i) =>
      shiftDay(clock.today, i - 6),
    ).map((day) => ({
      day,
      xp: history
        .filter((e) => !e.revokedAt && dbDateToDay(e.day) === day)
        .reduce((sum, e) => sum + e.amount, 0),
    }));
    const badges = [...sync.badges]
      .sort(
        (a, b) =>
          Number(b.earned) - Number(a.earned) ||
          b.value / b.target - a.value / a.target,
      )
      .map((badge) => {
        const def = BADGES.find((item) => item.key === badge.key)!;
        return {
          key: badge.key,
          icon: def.icon,
          tone: def.tone,
          earned: badge.earned,
          value: badge.value,
          target: badge.target,
          unlockedAt: badge.unlockedAt?.toISOString() ?? null,
        };
      });
    const nextAccent = ACCENTS.filter((a) => a.level > info.level).sort(
      (a, b) => a.level - b.level,
    )[0];
    return {
      today: clock.today,
      level: info,
      tier,
      title: titles.find((t) => t.level === tier)?.title ?? null,
      nextThemeLevel: nextAccent?.level ?? null,
      quests,
      streak: {
        current: streak.current,
        todayActive: streak.todayActive,
        jokersLeft: streak.jokersLeft,
        jokersPerMonth: JOKERS_PER_MONTH,
        /** Hier, un joker a gardé la série. */
        savedYesterday:
          streak.current > 0 &&
          streak.lastJoker === shiftDay(clock.today, -1),
        multiplier: streakMultiplier(streak.current),
      },
      badges,
      week,
    };
  }

  @Get('quests/:questId')
  async quest(
    @CurrentUserId() userId: string,
    @Param('questId', { schema: idSchema }) questId: string,
  ) {
    const quest = await getQuestDetail(userId, questId);
    if (!quest) throw new NotFoundException('not_found');
    return quest;
  }
}
