import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { cleanDescription } from '../modules/reading/catalog/clean.js';
import {
  getActiveRecommendations,
  getBookDetail,
  getLibrary,
  getReadingWeek,
} from '../modules/reading/queries.js';

const idSchema = z.string().min(1).max(64);

/** Lectures du module Reading (miroir des pages /reading de fluid-web). */
@Controller('views/reading')
export class ReadingViews {
  /** Page principale : toute la bibliothèque (en cours compris), les recos actives et les 7 derniers jours. */
  @Get()
  async page(@CurrentUserId() userId: string) {
    const [library, recos, week] = await Promise.all([
      getLibrary(userId),
      getActiveRecommendations(userId),
      getReadingWeek(userId),
    ]);
    return { library, recos, week };
  }

  /** Fiche d'un livre : le livre du catalogue, l'entrée de bibliothèque de l'utilisateur, notes, sessions. */
  @Get(':bookId')
  async book(
    @CurrentUserId() userId: string,
    @Param('bookId', { schema: idSchema }) bookId: string,
  ) {
    const detail = await getBookDetail(userId, bookId);
    if (!detail) throw new NotFoundException('not_found');
    const { book, userBook } = detail;
    return {
      book: {
        id: book.id,
        title: book.title,
        authors: book.authors,
        coverUrl: book.coverUrl,
        pageCount: book.pageCount,
        publishedYear: book.publishedYear,
        description: cleanDescription(book.description),
      },
      userBook: userBook
        ? {
            status: userBook.status,
            rating: userBook.rating,
            progressPages: userBook.progressPages,
          }
        : null,
      coverColor: detail.coverColor,
      progress: detail.progress,
      eveningsLeft: detail.eveningsLeft,
      community: detail.community,
      notes: detail.notes.map((note) => ({
        id: note.id,
        kind: note.kind,
        content: note.content,
        page: note.page,
        createdAt: note.createdAt,
      })),
      sessions: detail.sessions,
    };
  }
}
