/**
 * Mots importants du portrait : l'IA les entoure de **doubles astérisques**.
 * Ces marqueurs ne sont jamais montrés tels quels : surlignés à l'affichage, retirés ailleurs.
 */
export type TextSegment = { text: string; highlight: boolean };

const MARKER = /\*\*(.+?)\*\*/g;

export function parseHighlights(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(MARKER)) {
    const index = match.index ?? 0;
    if (index > last)
      segments.push({ text: text.slice(last, index), highlight: false });
    segments.push({ text: match[1], highlight: true });
    last = index + match[0].length;
  }
  if (last < text.length)
    segments.push({ text: text.slice(last), highlight: false });
  // Astérisques orphelins (marqueur mal fermé) : retirés.
  return segments.map((s) =>
    s.highlight ? s : { ...s, text: s.text.replace(/\*+/g, '') },
  );
}

export function stripHighlights(text: string): string {
  return parseHighlights(text)
    .map((s) => s.text)
    .join('');
}

/** Garde au plus `max` mises en avant (les suivantes redeviennent du texte normal). */
export function limitHighlights(text: string, max: number): string {
  let count = 0;
  return text.replace(MARKER, (whole, inner: string) =>
    ++count <= max ? whole : inner,
  );
}
