/**
 * Couleurs des couvertures : celles déjà en base (calculées par fluid-web, base partagée).
 * Le calcul (sharp) n'est pas porté pour l'instant : sans couleur, l'interface garde sa teinte par défaut.
 */
export async function ensureCoverColors(
  books: { id: string; coverUrl: string | null; coverColor: string | null }[],
): Promise<Map<string, string | null>> {
  return new Map(books.map((book) => [book.id, book.coverColor]));
}
