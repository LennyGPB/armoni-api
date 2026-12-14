import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { CurrentUserId } from '../common/current-user.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BooksService } from './books.service.js';

const searchSchema = z.strictObject({ q: z.string().trim().min(2).max(120) });

@Controller('books')
export class BooksController {
  constructor(
    private readonly books: BooksService,
    private readonly prisma: PrismaService,
  ) {}

  /** Autocomplétion (tapée au clavier) : 30 recherches par minute. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('search')
  async search(
    @CurrentUserId() userId: string,
    @Query({ schema: searchSchema }) query: z.infer<typeof searchSchema>,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { locale: true },
    });
    return this.books.search(query.q, user?.locale === 'en' ? 'en' : 'fr');
  }
}
