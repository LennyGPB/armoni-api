-- Moyenne des notes de tous les lecteurs d'un livre (fiche livre).
CREATE INDEX "UserBook_bookId_rating_idx" ON "UserBook"("bookId", "rating");
