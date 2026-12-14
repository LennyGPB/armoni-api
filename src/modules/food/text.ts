/** Normalisation d'un nom d'aliment : minuscules, sans accents, sans pluriel simple. */
export function foodKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/(s|x)$/, '') : w))
    .join(' ');
}

/** Liste « champignons, arachides ; fruits de mer » → mots-clés normalisés. */
export function splitList(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/[,;\n/]|\bet\b|\band\b/i)
    .map((part) => foodKey(part))
    .filter((part) => part.length > 1);
}
