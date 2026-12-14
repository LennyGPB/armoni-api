-- Module Alimentation : planning des repas, liste de courses, recettes favorites.
-- CreateEnum
CREATE TYPE "Aisle" AS ENUM ('produce', 'bakery', 'meat', 'fish', 'dairy', 'grocery', 'frozen', 'drinks', 'household', 'other');

-- CreateEnum
CREATE TYPE "ShoppingSource" AS ENUM ('PLAN', 'DUMP', 'MANUAL');

-- AlterEnum
ALTER TYPE "AiCallKind" ADD VALUE 'FOOD_PLAN';

-- CreateTable
CREATE TABLE "MealPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "meals" JSONB NOT NULL,
    "instruction" TEXT,
    "aiCallId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MealPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingListItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION,
    "unit" TEXT,
    "aisle" "Aisle" NOT NULL DEFAULT 'other',
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "have" BOOLEAN NOT NULL DEFAULT false,
    "source" "ShoppingSource" NOT NULL,
    "planId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShoppingListItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FavoriteRecipe" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "recipe" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FavoriteRecipe_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MealPlan_userId_active_idx" ON "MealPlan"("userId", "active");

-- CreateIndex
CREATE INDEX "ShoppingListItem_userId_idx" ON "ShoppingListItem"("userId");

-- CreateIndex
CREATE INDEX "FavoriteRecipe_userId_idx" ON "FavoriteRecipe"("userId");

-- AddForeignKey
ALTER TABLE "MealPlan" ADD CONSTRAINT "MealPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FavoriteRecipe" ADD CONSTRAINT "FavoriteRecipe_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Données : les articles ajoutés par le dump (Item SHOPPING_ITEM) rejoignent la liste de courses.
INSERT INTO "ShoppingListItem" ("id", "userId", "name", "quantity", "aisle", "checked", "source", "createdAt")
SELECT 'mig_' || md5(i."id"), i."userId", i."title",
  CASE WHEN (i."data"->>'quantity') ~ '^[0-9]+([.,][0-9]+)?$' THEN replace(i."data"->>'quantity', ',', '.')::double precision END,
  'other', COALESCE(i."status" = 'bought', false), 'DUMP', i."createdAt"
FROM "Item" i
WHERE i."type" = 'SHOPPING_ITEM'
ON CONFLICT DO NOTHING;
