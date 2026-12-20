import { describe, expect, it } from 'vitest';

import { normalizeToolCalls } from '../dump/parse.js';
import { summaryTranslator } from '../dump/run.js';
import { countdown, nextOccurrence } from './couple/dates.js';
import { loadInsight, moodFromCheckin, needsSupport } from './mental/mood.js';
import { addMonths, findPet } from './pets/care.js';
import {
  dailyTimesFor,
  nightDuration,
  sleepTrends,
  usualRhythm,
  type Night,
} from './sleep/rhythm.js';

const night = (i: number, data: Partial<Night> = {}): Night => ({
  day: `2026-12-${String(i).padStart(2, '0')}`,
  bedTime: '23:30',
  wakeTime: '07:30',
  durationMin: 480,
  quality: 3,
  factors: [],
  sport: false,
  ...data,
});

describe('sommeil', () => {
  it('compte une nuit qui passe minuit et refuse les durées absurdes', () => {
    expect(nightDuration('01:00', '07:30')).toBe(390);
    expect(nightDuration('23:15', '07:00')).toBe(465);
    expect(nightDuration('07:00', '07:10')).toBeNull();
    expect(nightDuration('08:00', '07:00')).toBeNull();
  });

  it('trouve le rythme réel de part et d’autre de minuit', () => {
    const beds = ['23:30', '00:30', '23:45', '00:15', '00:00'];
    const nights = beds.map((bedTime, i) => night(i + 1, { bedTime }));
    expect(usualRhythm(nights)?.bedTime).toBe('00:00');
    expect(usualRhythm(nights.slice(0, 4))).toBeNull();
  });

  it('cale le brief après le réveil et le check-in avant le coucher, le même jour', () => {
    expect(dailyTimesFor({ bedTime: '23:30', wakeTime: '07:30' })).toEqual({
      briefTime: '07:45',
      checkinTime: '22:30',
    });
    expect(
      dailyTimesFor({ bedTime: '02:00', wakeTime: '10:00' }).checkinTime,
    ).toBe('23:45');
  });

  it('montre une tendance seulement avec assez de nuits et un écart net', () => {
    const good = [1, 2, 3].map((i) => night(i, { sport: true }));
    const bad = [4, 5, 6].map((i) =>
      night(i, { factors: ['coffee'], durationMin: 400, quality: 1 }),
    );
    const trends = sleepTrends([...good, ...bad]);
    expect(trends.find((t) => t.factor === 'coffee')).toMatchObject({
      effect: 'worse',
      minutes: -80,
      nights: 3,
    });
    expect(trends.find((t) => t.factor === 'sport')?.effect).toBe('better');
    expect(sleepTrends([...good, ...bad.slice(1)])).toEqual([]);
  });
});

describe('mental', () => {
  it('reprend le check-in du soir sans interpréter un mot libre', () => {
    expect(moodFromCheckin('great', 1)).toBe(5);
    expect(moodFromCheckin('bof', 2)).toBe(2);
    expect(moodFromCheckin('bof', null)).toBeNull();
  });

  it('compare jours chargés et légers, et repère une période difficile', () => {
    const days = [3, 2, 3, 5, 4, 4].map((mood, i) => ({
      day: `2026-12-0${i + 1}`,
      mood,
      load: i < 3 ? 6 : 1,
    }));
    expect(loadInsight(days)).toEqual({ busy: 2.7, light: 4.3 });
    expect(needsSupport(days)).toBe(false);
    expect(needsSupport(days.map((d) => ({ ...d, mood: 2 })))).toBe(true);
  });
});

describe('animaux et couple', () => {
  it('ajoute des mois sans déborder', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 3)).toBe('2027-03-15');
  });

  it('retrouve l’animal par son nom ou son espèce', () => {
    const pets = [
      { name: 'Rocky', species: 'dog' },
      { name: 'Mïa', species: 'cat' },
    ];
    expect(findPet(pets, 'rocky')?.name).toBe('Rocky');
    expect(findPet(pets, null, 'cat')?.name).toBe('Mïa');
    expect(findPet(pets, null)).toBeNull();
  });

  it('compte les jours avant une date qui revient', () => {
    expect(countdown('2020-12-25', true, '2026-12-20')).toEqual({
      next: '2026-12-25',
      inDays: 5,
      years: 6,
    });
    expect(nextOccurrence('2024-02-29', true, '2026-12-20')).toBe('2027-02-28');
    expect(nextOccurrence('2026-01-01', false, '2026-12-20')).toBeNull();
  });
});

describe('dump des nouveaux modules', () => {
  const run = (toolName: string, input: unknown) =>
    normalizeToolCalls([{ toolName, input }], {
      now: new Date('2026-12-20T09:00:00Z'),
      timeZone: 'Europe/Paris',
      locale: 'fr',
      t: summaryTranslator('fr'),
    }).actions[0];

  it('« couché 1h, levé 7h30, mal dormi »', () => {
    const action = run('logSleep', {
      bedTime: '01:00',
      wakeTime: '7h30',
      quality: 'bad',
    });
    expect(action.args).toMatchObject({
      date: '2026-12-20',
      durationMin: 390,
      quality: 1,
    });
    expect(action.summary).toBe('Nuit : 01:00 → 07:30, mal dormi');
    expect(run('logSleep', {})).toBeUndefined();
    expect(run('logSleep', { wakeTime: '07:00', hours: 6 }).args).toMatchObject(
      { bedTime: '01:00', durationMin: 360 },
    );
  });

  it('« vaccin de Rocky dans 2 semaines »', () => {
    const action = run('addPetCare', {
      pet: 'Rocky',
      kind: 'vaccine',
      when: { inWeeks: 2 },
    });
    expect(action.args).toMatchObject({ date: '2027-01-03', repeatMonths: 12 });
    expect(action.summary).toBe('Rocky : vaccin · dimanche 3 janvier');
    expect(
      run('addPetCare', { pet: 'Rocky', kind: 'other', title: 'Griffes' })
        .summary,
    ).toContain('Rocky : Griffes');
  });

  it('« elle a parlé de ce resto »', () => {
    expect(
      run('saveCoupleWish', { text: 'Le resto japonais', kind: 'outing' })
        .summary,
    ).toBe('Envie à deux : Le resto japonais');
  });
});
