import type { ProposedAction } from '../../../dump/schemas.js';
import { prisma } from '../../../prisma/client.js';

import { resolveBook } from '../catalog/index.js';
import { findBestTitleMatch } from '../match.js';
import type { ModuleContext } from '../../types.js';
import type { ReadingToolName } from './definitions.js';

type ReadingAction = Extract<ProposedAction, { tool: ReadingToolName }>;

const isReading = (action: ProposedAction): action is ReadingAction =>
  action.tool === 'logReading' ||
  action.tool === 'saveBookNote' ||
  action.tool === 'addBookToList';

/**
 * À l'analyse d'un dump : retrouve chaque livre cité, d'abord dans la bibliothèque de l'utilisateur
 * (correspondance approximative), sinon dans le catalogue (couverture). Si une lecture ou une note
 * porte sur un livre absent de la bibliothèque, insère juste avant une carte
 * « Ajouter X à ta bibliothèque ? » (que l'utilisateur peut garder ou supprimer).
 */
export async function enrichReadingActions(
  ctx: ModuleContext,
  actions: ProposedAction[],
): Promise<ProposedAction[]> {
  if (!actions.some(isReading)) return actions;

  const library = await prisma.userBook.findMany({
    where: { userId: ctx.userId },
    select: { book: { select: { id: true, title: true, coverUrl: true } } },
  });
  const books = library.map((entry) => entry.book);
  const proposedAdds = new Set<string>();
  const result: ProposedAction[] = [];

  // Les livres inconnus sont cherchés ensemble (réseau), un seul appel par titre.
  const lookups = new Map<string, ReturnType<typeof resolveBook>>();
  const lookup = (title: string, author: string | null) => {
    const key = `${title}|${author ?? ''}`.toLowerCase();
    let running = lookups.get(key);
    if (!running) {
      running = resolveBook(
        { title, author },
        { locale: ctx.locale, create: false },
      );
      running.catch(() => undefined); // l'erreur est traitée là où on l'attend
      lookups.set(key, running);
    }
    return running;
  };
  for (const action of actions)
    if (
      isReading(action) &&
      !findBestTitleMatch(action.args.book, books, (book) => book.title)
    )
      void lookup(action.args.book, action.args.author);

  for (const action of actions) {
    if (!isReading(action)) {
      result.push(action);
      continue;
    }
    const owned = findBestTitleMatch(
      action.args.book,
      books,
      (book) => book.title,
    );
    if (owned) {
      result.push({
        ...action,
        args: {
          ...action.args,
          book: owned.title,
          bookId: owned.id,
          cover: owned.coverUrl,
          inLibrary: true,
        },
      } as ReadingAction);
      continue;
    }

    let found = null;
    try {
      found = await lookup(action.args.book, action.args.author);
    } catch (error) {
      console.warn("[reading] livre non retrouvé à l'analyse", error);
    }
    const resolved = {
      bookId: found?.id ?? null,
      cover: found?.coverUrl ?? null,
      inLibrary: false,
    };
    // Titre officiel du catalogue quand le livre est retrouvé (« sapiens » → « Sapiens »).
    const enriched = {
      ...action,
      args: {
        ...action.args,
        ...resolved,
        book: found?.title ?? action.args.book,
      },
    } as ReadingAction;

    // Carte d'ajout avant une lecture / une note sur un livre absent de la bibliothèque (une seule par livre).
    const key = (found?.id ?? action.args.book).toLowerCase();
    if (action.tool !== 'addBookToList' && !proposedAdds.has(key)) {
      const alreadyProposed = result.some(
        (a) =>
          a.tool === 'addBookToList' &&
          (a.args.bookId ?? a.args.book.toLowerCase()) === key,
      );
      if (!alreadyProposed) {
        result.push({
          id: `${action.id}-add`,
          summary: '',
          module: 'READING',
          tool: 'addBookToList',
          args: {
            book: found?.title ?? action.args.book,
            author: found?.authors[0] ?? action.args.author ?? null,
            status:
              action.tool === 'logReading' && action.args.event === 'finished'
                ? 'READ'
                : 'READING',
            ...resolved,
          },
        });
      }
      proposedAdds.add(key);
    }
    if (action.tool === 'addBookToList') proposedAdds.add(key);
    result.push(enriched);
  }
  return result;
}
