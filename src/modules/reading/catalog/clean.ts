/** « Titre - long sous-titre marketing » → « Titre » (on garde « Dune - Tome 1 »). */
export function cleanBookTitle(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  const [head, ...rest] = trimmed.split(' - ');
  const tail = rest.join(' - ');
  return tail.length > 24 ? head.trim() : trimmed;
}

/** Couverture Google Books en https, sans l'effet « page cornée ». */
export function cleanGoogleCover(url: string | undefined): string | null {
  if (!url) return null;
  return url.replace(/^http:\/\//, 'https://').replace(/&edge=curl/g, '');
}

export function yearOf(date: string | undefined | null): number | null {
  const match = date ? /^(\d{4})/.exec(date) : null;
  return match ? Number(match[1]) : null;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
};

/**
 * Résumé éditeur nettoyé, au format Markdown simple (`**gras**`, `*italique*`, `***les deux***`) :
 * le HTML de Google (<b>, <i>…) est converti, les encarts promotionnels (« ***PRÉCOMMANDE…*** »)
 * et les phrases criées en majuscules sont retirés. `null` s'il ne reste rien.
 */
export function cleanDescription(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const text = raw
    .replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<\s*\/?\s*(b|strong)\s*>/gi, '**')
    .replace(/<\s*\/?\s*(i|em)\s*>/gi, '*')
    .replace(/<[^>]+>/g, '')
    .replace(
      /&[a-z#0-9]+;/gi,
      (entity) => ENTITIES[entity.toLowerCase()] ?? ' ',
    )
    // Encart tout en majuscules entre *** : promotionnel, retiré.
    .replace(/\*{3,}([^*]*)\*{3,}/g, (match, inner: string) =>
      /\p{Ll}/u.test(inner) ? match : ' ',
    )
    // Puces Markdown en début de ligne (« * item ») : vraies puces.
    .replace(/^\s*\*\s+/gm, '• ')
    // Marqueurs vides laissés par le HTML (« **** », « ** ** »).
    .replace(/\*{2,}\s*\*{2,}/g, ' ');

  const paragraphs = text
    .split(/\n\s*\n|\n/)
    .map((paragraph) =>
      paragraph
        // Fin de phrase, éventuellement suivie d'un marqueur de mise en forme fermant.
        .split(/(?<=[.!?…]\**)\s+/)
        // Phrase criée (marketing) : au moins 12 lettres et aucune minuscule.
        .filter((sentence) => {
          const letters = sentence.replace(/[^\p{L}]/gu, '');
          return !(letters.length >= 12 && letters === letters.toUpperCase());
        })
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);

  const cleaned = paragraphs.join('\n\n').trim();
  return cleaned.length >= 20 ? cleaned : null;
}
