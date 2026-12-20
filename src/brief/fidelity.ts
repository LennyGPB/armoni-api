import { daysBetween } from '../daily/day.js';
import type { BriefFacts } from '../daily/facts-schema.js';

import type { BriefContent } from './schema.js';

/**
 * Vérification de fidélité, sans IA : tout nombre, horaire ou titre cité dans le brief
 * doit venir des faits. Utilisée à la génération (garde-fou) et par l'eval.
 */

export const MAX_WORDS = 90;
/** Valeurs des faits d'un module, sans les identifiants (liens de l'interface, cachés à l'IA). */
function factValues(facts: Record<string, string | number | boolean | null>) {
  return Object.entries(facts)
    .filter(([key]) => !key.endsWith('Id'))
    .map(([, value]) => value);
}

/** Faits presque vides : le texte doit rester court. */
export const MAX_WORDS_WHEN_EMPTY = 45;
export const MAX_SENTENCES = 4;
/** Première phrase = titre : objectif demandé à l'IA, et limite vérifiée (un peu de marge). */
export const HEADLINE_TARGET_WORDS = 8;
export const HEADLINE_MAX_WORDS = 10;

export type FidelityIssue =
  | { kind: 'number'; value: string }
  | { kind: 'time'; value: string }
  | { kind: 'title'; value: string }
  | { kind: 'length'; words: number; max: number }
  | { kind: 'sentences'; count: number }
  | { kind: 'headline'; words: number }
  | { kind: 'highlights'; count: number };

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Faits presque vides : ni tâche, ni retard, ni module. */
export function isNearlyEmpty(facts: BriefFacts): boolean {
  return (
    facts.tasks.length === 0 &&
    facts.overdue.length === 0 &&
    facts.modules.length === 0
  );
}

function factStrings(facts: BriefFacts): string[] {
  const values: string[] = [
    facts.weekday,
    ...(facts.firstName ? [facts.firstName] : []),
  ];
  for (const task of facts.tasks) values.push(task.title);
  for (const task of facts.overdue) values.push(task.title);
  for (const section of facts.modules)
    for (const value of factValues(section.facts))
      if (typeof value === 'string') values.push(value);
  if (facts.yesterday?.mood) values.push(facts.yesterday.mood);
  for (const value of factValues(facts.progress ?? {}))
    if (typeof value === 'string') values.push(value);
  return values.map(normalize);
}

function allowedNumbers(facts: BriefFacts): Set<string> {
  const numbers = new Set<string>();
  const add = (value: number | string) => {
    for (const match of String(value).match(/\d+(?:[.,]\d+)?/g) ?? [])
      numbers.add(match.replace(',', '.'));
  };
  // Comptes déductibles des faits.
  const todo = facts.tasks.filter((task) => !task.done).length;
  [
    facts.tasks.length,
    todo,
    facts.tasks.length - todo,
    facts.overdue.length,
  ].forEach(add);
  facts.date.split('-').forEach((part) => add(Number(part)));
  for (const task of facts.tasks) {
    add(task.title);
    if (task.time) task.time.split(':').forEach((part) => add(Number(part)));
  }
  for (const task of facts.overdue) {
    add(task.title);
    add(daysBetween(task.day, facts.date));
  }
  for (const section of facts.modules)
    for (const value of factValues(section.facts))
      if (typeof value === 'number' || typeof value === 'string') add(value);
  for (const value of factValues(facts.progress ?? {}))
    if (typeof value === 'number' || typeof value === 'string') add(value);
  if (facts.yesterday) {
    if (facts.yesterday.energy !== null) add(facts.yesterday.energy);
    add(facts.yesterday.postponedTasks);
  }
  return numbers;
}

const TIME =
  /\b([01]?\d|2[0-3])\s?(?:[:h])\s?([0-5]\d)\b|\b([01]?\d|2[0-3])\s?h\b/gi;
const QUOTED = /«\s*([^»]+?)\s*»|“([^”]+)”|"([^"]+)"/g;

function checkText(text: string, facts: BriefFacts, issues: FidelityIssue[]) {
  const strings = factStrings(facts);
  // Heures des tâches, et celles écrites dans les faits des modules (réservation, nuit, soin).
  const times = new Set([
    ...facts.tasks.flatMap((task) => (task.time ? [task.time] : [])),
    ...strings.flatMap((value) =>
      [...value.matchAll(TIME)].map(
        (m) => `${(m[1] ?? m[3]).padStart(2, '0')}:${m[2] ?? '00'}`,
      ),
    ),
  ]);

  // Horaires (14:30, 14h30, 9h).
  for (const match of text.matchAll(TIME)) {
    const hours = (match[1] ?? match[3]).padStart(2, '0');
    const minutes = match[2] ?? '00';
    const value = `${hours}:${minutes}`;
    if (!times.has(value)) issues.push({ kind: 'time', value });
  }
  const withoutTimes = text.replace(TIME, ' ');

  // Titres cités entre guillemets : doivent figurer dans les faits.
  for (const match of withoutTimes.matchAll(QUOTED)) {
    const title = normalize(match[1] ?? match[2] ?? match[3] ?? '');
    if (
      title &&
      !strings.some((value) => value.includes(title) || title.includes(value))
    )
      issues.push({ kind: 'title', value: title });
  }

  // Nombres (hors horaires et hors titres déjà vérifiés).
  const numbers = allowedNumbers(facts);
  const withoutTitles = withoutTimes.replace(QUOTED, ' ');
  for (const match of withoutTitles.match(/\d+(?:[.,]\d+)?/g) ?? []) {
    const value = match.replace(',', '.');
    if (!numbers.has(value)) issues.push({ kind: 'number', value });
  }
}

export function checkBriefFidelity(
  content: BriefContent,
  facts: BriefFacts,
): FidelityIssue[] {
  const issues: FidelityIssue[] = [];
  checkText(content.text, facts, issues);
  checkText(content.greeting, facts, issues);
  for (const highlight of content.highlights)
    checkText(highlight.text, facts, issues);

  const words = content.text.split(/\s+/).filter(Boolean).length;
  const max = isNearlyEmpty(facts) ? MAX_WORDS_WHEN_EMPTY : MAX_WORDS;
  if (words > max) issues.push({ kind: 'length', words, max });
  const sentences = content.text
    .split(/[.!?…]+(?:\s|$)/)
    .filter((part) => part.trim()).length;
  if (sentences > MAX_SENTENCES)
    issues.push({ kind: 'sentences', count: sentences });
  const headline = content.text.split(/(?<=[.!?…])\s+/)[0] ?? '';
  const headlineWords = headline.split(/\s+/).filter(Boolean).length;
  if (headlineWords > HEADLINE_MAX_WORDS)
    issues.push({ kind: 'headline', words: headlineWords });
  if (content.highlights.length > 3)
    issues.push({ kind: 'highlights', count: content.highlights.length });
  return issues;
}

/** Problèmes en clair, renvoyés à l'IA pour sa seconde tentative. */
export function describeIssues(issues: FidelityIssue[]): string {
  return issues
    .map((issue) => {
      switch (issue.kind) {
        case 'number':
          return `the number ${issue.value} is not in the facts`;
        case 'time':
          return `the time ${issue.value} is not in the facts`;
        case 'title':
          return `"${issue.value}" is not a title from the facts`;
        case 'length':
          return `text has ${issue.words} words, max is ${issue.max}`;
        case 'sentences':
          return `text has ${issue.count} sentences, max is ${MAX_SENTENCES}`;
        case 'headline':
          return `the first sentence (headline) has ${issue.words} words, max is ${HEADLINE_TARGET_WORDS}`;
        case 'highlights':
          return `${issue.count} highlights, max is 3`;
      }
    })
    .join('; ');
}
