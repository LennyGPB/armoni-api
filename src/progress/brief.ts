import { isoWeekday } from '../modules/routines/streak.js';

import { levelInfo } from './level.js';
import { syncProgress } from './service.js';

type Facts = Record<string, string | number>;

/**
 * Faits de progression pour le brief : seulement ce qui vaut d'être dit (série d'au moins
 * 3 jours, quête à 1 ou 2 pas du but, niveau suivant à moins de 20 %, et le lundi les
 * intentions de la semaine). `null` sinon.
 */
export async function progressBriefFacts(
  userId: string,
): Promise<Facts | null> {
  const sync = await syncProgress(userId);
  const facts: Facts = {};

  if (sync.streak.current >= 3) facts.streakDays = sync.streak.current;

  const almost = sync.quests
    .filter(
      (quest) =>
        !quest.state.done && !quest.state.failed && quest.title.length > 0,
    )
    .filter(
      (quest) => quest.metric !== 'NO_SPEND_WEEKEND' && quest.state.value > 0,
    )
    .map((quest) => ({ quest, left: quest.state.target - quest.state.value }))
    .filter(({ left }) => left > 0 && left <= 2)
    .sort((a, b) => a.left - b.left)[0];
  if (almost) {
    facts.questTitle = almost.quest.title;
    facts.questLeft = almost.left;
  }

  // Le lundi : les intentions choisies pendant la revue de la semaine.
  if (isoWeekday(sync.clock.today) === 1)
    sync.quests
      .filter((quest) => quest.origin === 'INTENTION' && quest.title.length > 0)
      .slice(0, 2)
      .forEach((quest, index) => {
        facts[`intention${index + 1}`] = quest.title;
      });

  const info = levelInfo(sync.xp, sync.level);
  if (!info.max && info.ratio >= 0.8) {
    facts.nextLevel = info.level + 1;
    facts.xpToNextLevel = info.left;
  }

  return Object.keys(facts).length > 0 ? facts : null;
}
