import type { BriefFacts } from './facts-schema.js';
import { emphasizeFacts, type TextSegment } from './emphasis.js';

/** Phrases du brief (la ponctuation reste attachée à sa phrase). */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export type BriefLink =
  { kind: 'book'; id: string } | { kind: 'task'; id: string };
export type BriefSegment = TextSegment & { link?: BriefLink };

const normalize = (value: string) =>
  value
    .replace(/^[«“"]\s*|\s*[»”"]$/g, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();

/** Titre cité → livre ou tâche des faits (pour en faire un lien). */
function linkFor(text: string, facts: BriefFacts): BriefLink | undefined {
  if (!/^[«“"]/.test(text)) return undefined;
  const title = normalize(text);
  const task = [...facts.tasks, ...facts.overdue].find(
    (t) => normalize(t.title) === title,
  );
  if (task) return { kind: 'task', id: task.id };
  for (const section of facts.modules) {
    const { currentBook, currentBookId, suggestedBook, suggestedBookId } =
      section.facts;
    if (
      typeof currentBook === 'string' &&
      typeof currentBookId === 'string' &&
      normalize(currentBook) === title
    )
      return { kind: 'book', id: currentBookId };
    if (
      typeof suggestedBook === 'string' &&
      typeof suggestedBookId === 'string' &&
      normalize(suggestedBook) === title
    )
      return { kind: 'book', id: suggestedBookId };
  }
  return undefined;
}

/** Une phrase en segments : mots importants en gras, titres reliés à leur livre ou tâche. */
export function briefSegments(
  sentence: string,
  facts: BriefFacts,
): BriefSegment[] {
  return emphasizeFacts(sentence).map((segment) =>
    segment.strong
      ? { ...segment, link: linkFor(segment.text, facts) }
      : segment,
  );
}
