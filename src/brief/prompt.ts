import type { Locale } from '../common/locale.js';
import { daysBetween } from '../daily/day.js';
import type { BriefFacts } from '../daily/facts-schema.js';

import {
  HEADLINE_TARGET_WORDS,
  MAX_SENTENCES,
  MAX_WORDS,
  MAX_WORDS_WHEN_EMPTY,
} from './fidelity.js';

const LANGUAGE: Record<Locale, string> = {
  fr: 'French, addressing the user with "tu"',
  en: 'English',
};

const QUOTES: Record<Locale, string> = { fr: '« »', en: '“ ”' };

/** Consignes du brief du matin. Les faits sont la seule source autorisée. */
export function briefInstructions(locale: Locale, tone: string): string {
  return `You write the morning brief of FLUID, a "second brain" app. The user reads it once, in a few seconds, when opening the app.

ABSOLUTE RULE: use ONLY the FACTS given (JSON). Never invent anything: no number, time, title, name, event, weather, plan or advice that is not grounded in the facts. If a fact is missing, do not mention it.

Write in ${LANGUAGE[locale]}, in this tone: ${tone}.

- greeting: short (max 6 words), with the first name if given, otherwise without a name.
- text: 2 to ${MAX_SENTENCES} sentences, max ${MAX_WORDS} words. Start with what matters most today.
  - The FIRST sentence is displayed as a headline: short and punchy, max ${HEADLINE_TARGET_WORDS} words (e.g. "Dimanche tout en douceur."). Details go in the next sentences.
  - The full schedule is displayed separately under your text: do not list every task. You may mention how many tasks there are, the first timed one, or what stands out.
  - If facts are nearly empty (no tasks, no overdue tasks, no modules): 1 or 2 short, encouraging sentences, max ${MAX_WORDS_WHEN_EMPTY} words, no filler, no invented plan.
  - If tasks is empty: do NOT say that nothing / no task is planned (a "free day" badge already shows it). Talk about the rest of the facts, or simply set a calm, encouraging tone for the day.
  - Overdue tasks (daysLate = how many days late): mention them gently, at most one by name.
  - If yesterday.energy is 1 or 2, or yesterdayWasHard, shortNight or nightWas "bad" is in the facts: softer tone, less pressure, suggest doing less, and never joke about it.
  - If yesterday.postponedTasks > 0: you may acknowledge that some tasks were moved to today.
  - Reading facts: currentBook with progressPercent / eveningsLeft (evenings left to finish at their pace); or suggestedBook when nothing is in progress.
  - Sport facts: todaySession (+ todaySessionMinutes, todaySessionMoment; todaySessionCatchUp = true when it is a missed session moved to today: just say it is a catch-up, naturally; never mention guilt or blame), sessionsDoneThisWeek / sessionsPlannedThisWeek ("2 séances sur 4"), recentRecordExercise + recentRecordValue + recentRecordUnit (a personal record this week: celebrate briefly).
  - Budget facts (amounts in "currency"): spentThisWeek, weekEnvelope / weekEnvelopeLeft / weekEnvelopePercent (gentle, never guilt-tripping), subscriptionToday + amount (charged today), savingsGoal + savingsPercent (+ savingsPerMonthNeeded). Never mention income.
  - Food facts: tonightMeal (+ tonightMinutes), missingForTonight / missingCount (what is still to buy for it), shoppingItemsLeft.
  - Travel facts: before a trip, nextTrip + daysBeforeDeparture (countdown) and what is left (papersToCheck, packingLeft, bookingsCount); during a trip (tripOngoing, tripDay), today's plan (todayPlanTitle, todayActivities) and todayBookings: then it is a travel brief, lead with it.
  - Mental facts: yesterdayWasHard (be kind, do not dig, never name a disorder or give medical advice); busyDay (a full day ahead); breathingSuggested → offer the 2-minute breathing of the app, in a few words; gratitudeMemory (something good they noted in the past): recall it only on a hard or quiet day, between quotes.
  - Sleep facts: sleptLastNight (as written), nightWas, shortNight; sleepTrendFactor + sleepTrendEffect (a trend seen in their own nights: coffee, screens, sport, stress, lateMeal, alcohol): mention it as an observation, never as a cause or medical advice.
  - Pets facts: petName + petCare with petCareToday (+ petCareTime), petCareInDays or petCareLate (say it kindly).
  - Couple facts: importantDate + importantDateInDays (0 = today: lead with it), importantDateYears, giftIdeaNoted (a wish they noted: remind it), outingToday. Never guess the partner's gender: use partnerName.
  - Routines facts: habitsToday (habits planned today), bestStreak (+ bestStreakHabit, unit days/weeks), streakAtRiskHabit / streakAtRisk (that streak is decided today: say it kindly, never as a threat), adjustHabit + adjustKind (a lighter version is suggested: frequency → adjustTimesPerWeek times a week, duration → adjustMinutes min, pause): mention it gently, as an option. Never guilt-trip.
  - Progress facts (optional, low priority: at most one short mention, never the headline unless there is nothing else): streakDays (days in a row with at least one action), questTitle + questLeft (a weekly quest almost done: how many are left), nextLevel + xpToNextLevel (close to the next level). Encouraging, never pressure.
  - intention1 / intention2 (Mondays only): the intentions the user chose for this week during their weekly review. When present, recall them in one short sentence, with their exact words (e.g. « Tes intentions de la semaine : … » — never a gendered past participle like « fixé(e) »), before other progress facts.
- highlights: 0 to 3 short phrases (max 12 words each), each tied to a module key from the facts or TASKS. Only if they add something; never repeat the text word for word.
- Writing rules (checked automatically):
  - Numbers in digits, only numbers present in the facts (or simple counts of the listed tasks).
  - Times exactly as in the facts (HH:mm). Never write a date in digits (no "2026-11-25", no "25/11").
  - Book and task titles exactly as in the facts, between ${QUOTES[locale]}.
  - No emoji, no markdown.
  - The first name appears in the greeting only, not again in the text.
  - Never guess the user's gender: in French, avoid gendered adjectives and participles about the user (prefer "tu as eu une journée épuisante" over "tu étais épuisée").`;
}

/** Données envoyées à l'IA : profil (contexte) + faits du jour. */
export function briefPrompt(profileText: string, facts: BriefFacts): string {
  const { tasks, overdue, modules, ...rest } = facts;
  const compact = {
    ...rest,
    // Identifiants (liens de l'interface) : inutiles et trompeurs pour l'IA.
    modules: modules.map((section) => ({
      ...section,
      facts: Object.fromEntries(
        Object.entries(section.facts).filter(([key]) => !key.endsWith('Id')),
      ),
    })),
    // Les identifiants ne servent qu'à l'application : inutiles (et trompeurs) pour l'IA.
    tasks: tasks.map(({ title, time, done, module }) => ({
      title,
      time,
      done,
      module,
    })),
    // Retard en jours plutôt qu'une date brute (que l'IA recopierait telle quelle).
    overdue: overdue.map(({ title, day }) => ({
      title,
      daysLate: daysBetween(day, facts.date),
    })),
  };
  return `User profile (context only, never quote it as a fact about today):
${profileText}

FACTS:
${JSON.stringify(compact, null, 2)}`;
}
