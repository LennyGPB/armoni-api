import type { ActionArgs, ToolName } from './schemas.js';

/**
 * Résumé lisible d'une action, dans la langue de l'utilisateur.
 * Construit à partir des champs (et non par l'IA) : il reste juste après une correction,
 * et le client le recalcule à chaque modification.
 */

export const SUMMARY_KEYS = [
  'createTask',
  'createNote',
  'logExpense',
  'addShoppingItem',
  'addShoppingItemQuantity',
  'logReading',
  'logReadingPages',
  'logReadingPercent',
  'logReadingAtPage',
  'logReadingStarted',
  'logReadingFinished',
  'logReadingAbandoned',
  'saveBookNoteQuote',
  'saveBookNoteThought',
  'addBookToList',
  'logWorkout',
  'logWorkoutDuration',
  'logWorkoutDistance',
  'logWorkoutSets',
  'logWorkoutPlanned',
  'updateSportGoal',
  'updateSportEquipment',
  'updateSportSessions',
  'logMeal',
  'logRefund',
  'addBooking',
  'addBookingDate',
  'addTripMoment',
  'logMood',
  'addGratitude',
  'logSleep',
  'logSleepHours',
  'logSleepOnly',
  'addPetCare',
  'addPetCareDone',
  'logPetWeight',
  'saveCoupleWish',
  'saveCoupleWishDate',
  'addImportantDate',
  'updateFoodDiet',
  'updateFoodAvoid',
  'updateFoodDislike',
  'saveRecipe',
  'addSavings',
  'checkHabit',
  'checkHabitNew',
  'checkHabitChoose',
  'createHabitDaily',
  'createHabitWeekly',
  'createHabitWeekdays',
  'saveTripIdea',
  'saveTripIdeaPeriod',
  'whenDate',
  'whenDateTime',
  'suggestIdentity',
  'suggestAspiration',
  'suggestInterest',
  'suggestRhythm',
] as const;
export type SummaryKey = (typeof SUMMARY_KEYS)[number];

export type SummaryTranslate = (
  key: SummaryKey,
  values: Record<string, string | number>,
) => string;

type Summarizable = {
  [T in ToolName]: { tool: T; args: ActionArgs<T> };
}[ToolName];

function formatDate(date: string, locale: string): string {
  // Date locale pure : formatée en UTC pour ne jamais glisser d'un jour.
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

function formatAmount(
  amount: number,
  currency: string,
  locale: string,
): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

function truncate(value: string, max = 80): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

export function summarizeAction(
  action: Summarizable,
  t: SummaryTranslate,
  locale: string,
): string {
  switch (action.tool) {
    case 'createTask': {
      const { title, date, time } = action.args;
      if (!date) return t('createTask', { title });
      const when = time
        ? t('whenDateTime', { date: formatDate(date, locale), time })
        : t('whenDate', { date: formatDate(date, locale) });
      return `${t('createTask', { title })} · ${when}`;
    }
    case 'createNote':
      return t('createNote', { content: truncate(action.args.content) });
    case 'addBooking':
      return action.args.date
        ? t('addBookingDate', {
            title: action.args.title,
            date: formatDate(action.args.date, locale),
          })
        : t('addBooking', { title: action.args.title });
    case 'addTripMoment':
      return t('addTripMoment', { text: truncate(action.args.text) });
    case 'logMood':
      return t('logMood', { mood: String(action.args.mood) });
    case 'addGratitude':
      return t('addGratitude', { text: truncate(action.args.text) });
    case 'logSleep': {
      const { bedTime, wakeTime, durationMin } = action.args;
      const quality = String(action.args.quality ?? 0);
      if (bedTime && wakeTime)
        return t('logSleep', { bedTime, wakeTime, quality });
      if (durationMin)
        return t('logSleepHours', {
          duration: `${Math.floor(durationMin / 60)} h${durationMin % 60 ? ` ${String(durationMin % 60).padStart(2, '0')}` : ''}`,
          quality,
        });
      return t('logSleepOnly', { quality });
    }
    case 'addPetCare': {
      const { pet, title, date, time, done } = action.args;
      const what = {
        pet,
        kind: title ? 'titled' : action.args.kind,
        title: title ?? '',
      };
      if (done) return t('addPetCareDone', what);
      const day = formatDate(date, locale);
      return `${t('addPetCare', what)} · ${
        time
          ? t('whenDateTime', { date: day, time })
          : t('whenDate', { date: day })
      }`;
    }
    case 'logPetWeight':
      return t('logPetWeight', {
        pet: action.args.pet,
        weight: new Intl.NumberFormat(locale).format(action.args.kg),
      });
    case 'saveCoupleWish':
      return action.args.plannedOn
        ? t('saveCoupleWishDate', {
            text: truncate(action.args.text),
            date: formatDate(action.args.plannedOn, locale),
          })
        : t('saveCoupleWish', {
            text: truncate(action.args.text),
            kind: action.args.kind,
          });
    case 'addImportantDate':
      return t('addImportantDate', {
        title: action.args.title,
        date: formatDate(action.args.date, locale),
      });
    case 'saveRecipe':
      return t('saveRecipe', {
        title: truncate(action.args.title),
        minutes: action.args.minutes,
        idea: String(action.args.idea),
      });
    case 'updateFoodProfile':
      if (action.args.diet)
        return t('updateFoodDiet', { value: action.args.diet });
      if (action.args.avoid)
        return t('updateFoodAvoid', { value: action.args.avoid });
      return t('updateFoodDislike', { value: action.args.dislike ?? '' });
    case 'addSavings':
      return t('addSavings', {
        amount: formatAmount(action.args.amount, action.args.currency, locale),
        goal: action.args.goal,
      });
    case 'logExpense':
      if (action.args.kind === 'REFUND')
        return t('logRefund', {
          amount: formatAmount(
            action.args.amount,
            action.args.currency,
            locale,
          ),
          label: action.args.label,
        });
      return t('logExpense', {
        amount: formatAmount(action.args.amount, action.args.currency, locale),
        label: action.args.label,
      });
    case 'addShoppingItem':
      return action.args.quantity
        ? t('addShoppingItemQuantity', {
            name: action.args.name,
            quantity: action.args.quantity,
          })
        : t('addShoppingItem', { name: action.args.name });
    case 'logReading': {
      const { book, event, pages, page, percent } = action.args;
      if (event === 'pages_read' && pages !== null)
        return t('logReadingPages', { book, pages });
      if (event === 'at_page' && page !== null)
        return t('logReadingAtPage', { book, page });
      if (event === 'percent' && percent !== null)
        return t('logReadingPercent', { book, percent });
      if (event === 'started') return t('logReadingStarted', { book });
      if (event === 'finished') return t('logReadingFinished', { book });
      if (event === 'abandoned') return t('logReadingAbandoned', { book });
      return t('logReading', { book });
    }
    case 'saveBookNote':
      return action.args.kind === 'QUOTE'
        ? t('saveBookNoteQuote', {
            book: action.args.book,
            content: truncate(action.args.content, 60),
          })
        : t('saveBookNoteThought', {
            book: action.args.book,
            content: truncate(action.args.content, 60),
          });
    case 'addBookToList':
      return t('addBookToList', {
        book: action.args.book,
        status: action.args.status,
      });
    case 'logWorkout':
      if (action.args.planSessionId)
        return t('logWorkoutPlanned', { activity: action.args.activity });
      if (action.args.sets && action.args.reps)
        return t('logWorkoutSets', {
          sets: action.args.sets,
          reps: action.args.reps,
          exercise: action.args.exercise ?? action.args.activity,
        });
      if (action.args.distanceKm)
        return t('logWorkoutDistance', {
          activity: action.args.activity,
          distance: action.args.distanceKm,
          duration: action.args.durationMin ?? 0,
        });
      return action.args.durationMin !== null
        ? t('logWorkoutDuration', {
            activity: action.args.activity,
            duration: action.args.durationMin,
          })
        : t('logWorkout', { activity: action.args.activity });
    case 'updateSportProfile':
      if (action.args.equipment)
        return t('updateSportEquipment', { value: action.args.equipment });
      if (action.args.goal)
        return t('updateSportGoal', { value: action.args.goal });
      return t('updateSportSessions', {
        count: action.args.sessionsPerWeek ?? 0,
      });
    case 'logMeal':
      return t('logMeal', { description: truncate(action.args.description) });
    case 'checkHabit':
      if (action.args.habitId)
        return t('checkHabit', { habit: action.args.habit });
      if (action.args.candidates.length > 0)
        return t('checkHabitChoose', { habit: action.args.habit });
      return t('checkHabitNew', { habit: action.args.habit });
    case 'createHabit': {
      const { name, frequency, timesPerWeek, weekdays } = action.args;
      if (frequency === 'WEEKLY')
        return t('createHabitWeekly', { name, count: timesPerWeek ?? 1 });
      if (frequency === 'WEEKDAYS') {
        const days = weekdays
          .map((day) =>
            new Intl.DateTimeFormat(locale, {
              weekday: 'short',
              timeZone: 'UTC',
            }).format(
              // 5 janvier 2026 : un lundi.
              new Date(Date.UTC(2026, 0, 4 + day)),
            ),
          )
          .join(', ');
        return t('createHabitWeekdays', { name, days });
      }
      return t('createHabitDaily', { name });
    }
    case 'saveTripIdea':
      return action.args.period
        ? t('saveTripIdeaPeriod', {
            destination: action.args.destination,
            period: action.args.period,
          })
        : t('saveTripIdea', { destination: action.args.destination });
    case 'suggestProfileUpdate': {
      const { field, value } = action.args;
      if (field === 'identity') return t('suggestIdentity', { value });
      if (field === 'aspirations') return t('suggestAspiration', { value });
      if (field === 'interests') return t('suggestInterest', { value });
      return t('suggestRhythm', { value });
    }
  }
}
