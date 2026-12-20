/**
 * Mots importants du brief, repérés sans IA : les titres entre guillemets, les horaires,
 * et les chiffres avec leur unité (« 4 jours », « 40 % »). Tout le reste reste en texte normal.
 */
const IMPORTANT =
  /«[^»]+»|“[^”]+”|"[^"]+"|\b(?:[01]?\d|2[0-3])\s?[:h]\s?[0-5]\d\b|\d+(?:[.,]\d+)?(?:\s?%|\s\p{L}+(?![\p{L}'’]))?/gu;

export type TextSegment = { text: string; strong: boolean };

export function emphasizeFacts(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(IMPORTANT)) {
    const start = match.index ?? 0;
    if (start > last)
      segments.push({ text: text.slice(last, start), strong: false });
    segments.push({ text: match[0], strong: true });
    last = start + match[0].length;
  }
  if (last < text.length)
    segments.push({ text: text.slice(last), strong: false });
  return segments;
}
