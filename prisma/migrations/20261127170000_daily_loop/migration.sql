-- Phase 5 : boucle quotidienne (brief du matin, check-in du soir, statut des tâches).

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'DONE', 'SKIPPED');

-- AlterEnum
ALTER TYPE "AiCallKind" ADD VALUE 'BRIEF';

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "taskStatus" "TaskStatus";

-- AlterTable
ALTER TABLE "UserProfile" ADD COLUMN     "briefPush" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "briefTime" TEXT NOT NULL DEFAULT '08:00',
ADD COLUMN     "checkinPush" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "checkinTime" TEXT NOT NULL DEFAULT '22:30';

-- CreateTable
CREATE TABLE "Brief" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "facts" JSONB NOT NULL,
    "content" JSONB NOT NULL,
    "aiCallId" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "Brief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Checkin" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "mood" TEXT NOT NULL,
    "energy" INTEGER,
    "answers" JSONB NOT NULL,
    "dumpId" TEXT,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Checkin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Brief_userId_date_key" ON "Brief"("userId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Checkin_userId_date_key" ON "Checkin"("userId", "date");

-- CreateIndex
CREATE INDEX "Item_userId_type_date_idx" ON "Item"("userId", "type", "date");

-- AddForeignKey
ALTER TABLE "Brief" ADD CONSTRAINT "Brief_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkin" ADD CONSTRAINT "Checkin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Données : statut des tâches existantes (l'ancien champ texte `status` valait « todo » / « done »).
UPDATE "Item" SET "taskStatus" = CASE WHEN "status" = 'done' THEN 'DONE'::"TaskStatus" ELSE 'TODO'::"TaskStatus" END
WHERE "type" = 'TASK';
UPDATE "Item" SET "status" = NULL WHERE "type" = 'TASK';

-- Données : horaires déduits du rythme déclaré à l'onboarding.
UPDATE "UserProfile" SET "briefTime" = '07:00', "checkinTime" = '22:00' WHERE "rhythm"->>'chronotype' = 'early';
UPDATE "UserProfile" SET "briefTime" = '09:00', "checkinTime" = '23:30' WHERE "rhythm"->>'chronotype' = 'late';
