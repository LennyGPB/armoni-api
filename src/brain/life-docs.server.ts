import type { LocalDay } from '../daily/day.js';
import type { UserClock } from '../daily/clock.js';
import { getCouple } from '../modules/couple/service.js';
import type { ModuleKey } from '../modules/keys.js';
import { getPets } from '../modules/pets/service.js';
import { getNights } from '../modules/sleep/service.js';
import { dayToDbDate, dbDateToDay, shiftDay } from '../daily/day.js';
import { prisma } from '../prisma/client.js';

import type { BrainDoc } from './dataset.js';

const DAYS = 180;
const MOODS = ['very hard', 'low', 'so-so', 'good', 'great'];
const NIGHTS = ['mal dormi, bad', 'moyen, average', 'bien dormi, good'];

/** Humeurs, nuits, animaux et envies à deux, consultables par « Mon cerveau » (modules actifs). */
export async function lifeDocs(
  userId: UserClock['userId'],
  today: LocalDay,
  modules: readonly ModuleKey[],
): Promise<BrainDoc[]> {
  const since = { gte: dayToDbDate(shiftDay(today, -DAYS)) };
  const on = (key: ModuleKey) => modules.includes(key);
  const [moods, thanks, nights, pets, couple] = await Promise.all([
    on('MENTAL')
      ? prisma.moodLog.findMany({ where: { userId, date: since } })
      : [],
    on('MENTAL')
      ? prisma.gratitude.findMany({ where: { userId, date: since } })
      : [],
    on('SLEEP') ? getNights(userId, today, DAYS) : [],
    on('PETS') ? getPets(userId, today) : [],
    on('COUPLE') ? getCouple(userId, today) : null,
  ]);
  return [
    ...moods.map((m): BrainDoc => ({
      id: m.id,
      kind: 'mood',
      title: m.note ?? MOODS[m.mood - 1],
      text: `humeur mood ${m.mood}/5 ${MOODS[m.mood - 1]} ${m.tags.join(' ')}`,
      day: dbDateToDay(m.date),
      href: '/mental',
    })),
    ...thanks.map((g): BrainDoc => ({
      id: g.id,
      kind: 'gratitude',
      title: g.text,
      text: 'gratitude merci grateful',
      day: dbDateToDay(g.date),
      href: '/mental',
    })),
    ...nights.map((n): BrainDoc => ({
      id: n.day,
      kind: 'sleep',
      title: n.durationMin
        ? `${Math.floor(n.durationMin / 60)} h ${String(n.durationMin % 60).padStart(2, '0')}`
        : NIGHTS[(n.quality ?? 2) - 1].split(',')[0],
      text: `sommeil nuit sleep night ${n.bedTime ?? ''} → ${n.wakeTime ?? ''} ${n.quality ? NIGHTS[n.quality - 1] : ''} ${n.factors.join(' ')}`,
      day: n.day,
      href: '/sleep',
    })),
    ...pets.flatMap((pet): BrainDoc[] => [
      {
        id: pet.id,
        kind: 'pet',
        title: pet.name,
        text: `animal pet ${pet.species} ${pet.weights.at(-1) ? `poids weight ${pet.weights.at(-1)!.grams / 1000} kg` : ''} ${pet.birthDate ? `né born ${pet.birthDate}` : ''}`,
        day: null,
        href: '/pets',
      },
      ...[...pet.upcoming, ...pet.done].map((care): BrainDoc => ({
        id: care.id,
        kind: 'pet',
        title: `${pet.name} · ${care.title ?? care.kind}`,
        text: `animal pet ${care.kind} vaccin vétérinaire soin ${care.done ? 'fait done' : 'prévu planned'} ${care.time ?? ''}`,
        day: care.day,
        href: '/pets',
      })),
    ]),
    ...(couple
      ? [
          ...couple.dates.map((d): BrainDoc => ({
            id: d.id,
            kind: 'couple',
            title: d.title,
            text: `couple date importante anniversaire birthday ${d.date} (next ${d.next})`,
            day: null,
            href: '/couple',
          })),
          ...[
            ...couple.planned,
            ...couple.outings,
            ...couple.gifts,
            ...couple.done,
          ].map((w): BrainDoc => ({
            id: w.id,
            kind: 'couple',
            title: w.text,
            text: `couple ${w.kind === 'gift' ? 'cadeau gift' : 'sortie envie outing'} ${w.detail ?? ''} ${w.done ? 'fait done' : ''}`,
            day: w.plannedOn,
            href: '/couple',
          })),
        ]
      : []),
  ];
}
