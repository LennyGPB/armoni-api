-- Module Routines : habitudes et coches.

-- CreateEnum
CREATE TYPE "HabitFrequency" AS ENUM ('DAILY', 'WEEKLY', 'WEEKDAYS');

-- CreateEnum
CREATE TYPE "HabitMoment" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING');

-- CreateEnum
CREATE TYPE "HabitStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "HabitCheckSource" AS ENUM ('TAP', 'DUMP', 'CHECKIN');

-- AlterEnum
ALTER TYPE "AiCallKind" ADD VALUE 'ROUTINES_SUGGEST';

-- CreateTable
CREATE TABLE "Habit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "frequency" "HabitFrequency" NOT NULL DEFAULT 'DAILY',
    "timesPerWeek" INTEGER,
    "weekdays" INTEGER[],
    "moment" "HabitMoment",
    "targetMinutes" INTEGER,
    "aspiration" TEXT,
    "status" "HabitStatus" NOT NULL DEFAULT 'ACTIVE',
    "pauses" JSONB NOT NULL DEFAULT '[]',
    "adjustDismissedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Habit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HabitCheck" (
    "id" TEXT NOT NULL,
    "habitId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "source" "HabitCheckSource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HabitCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Habit_userId_status_idx" ON "Habit"("userId", "status");

-- CreateIndex
CREATE INDEX "HabitCheck_userId_date_idx" ON "HabitCheck"("userId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "HabitCheck_habitId_date_key" ON "HabitCheck"("habitId", "date");

-- AddForeignKey
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HabitCheck" ADD CONSTRAINT "HabitCheck_habitId_fkey" FOREIGN KEY ("habitId") REFERENCES "Habit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HabitCheck" ADD CONSTRAINT "HabitCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Données : les habitudes gardées (réglages du module) deviennent des lignes « Habit » quotidiennes.
INSERT INTO "Habit" ("id", "userId", "name", "createdAt", "updatedAt")
SELECT 'mig_' || md5(m."userId" || (h->>'id')), m."userId", h->>'name', m."createdAt", CURRENT_TIMESTAMP
FROM "UserModule" m, jsonb_array_elements(COALESCE(m."settings"->'habits', '[]'::jsonb)) h
WHERE m."key" = 'ROUTINES' AND h->>'name' IS NOT NULL
ON CONFLICT DO NOTHING;

-- Données : les coches enregistrées par le dump (Item HABIT_CHECK) rattachées à l'habitude de même nom.
-- Le jour local est approché par l'instant + 12 h (fuseaux de -12 h à +12 h).
INSERT INTO "HabitCheck" ("id", "habitId", "userId", "date", "source", "createdAt")
SELECT DISTINCT ON (h."id", ((COALESCE(i."date", i."createdAt") + interval '12 hours')::date))
  'mig_' || md5(i."id"), h."id", i."userId",
  (COALESCE(i."date", i."createdAt") + interval '12 hours')::date, 'DUMP', i."createdAt"
FROM "Item" i
JOIN "Habit" h ON h."userId" = i."userId" AND lower(h."name") = lower(i."title")
WHERE i."type" = 'HABIT_CHECK'
ON CONFLICT DO NOTHING;
