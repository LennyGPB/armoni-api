-- Module Sport : programmes, séances, séries.
-- CreateEnum
CREATE TYPE "WorkoutKind" AS ENUM ('PLANNED', 'FREE');

-- CreateEnum
CREATE TYPE "WorkoutSource" AS ENUM ('APP', 'DUMP', 'CHECKIN');

-- AlterEnum
ALTER TYPE "AiCallKind" ADD VALUE 'SPORT_PLAN';

-- CreateTable
CREATE TABLE "WorkoutPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessions" JSONB NOT NULL,
    "note" TEXT,
    "instruction" TEXT,
    "aiCallId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkoutPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Workout" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" "WorkoutKind" NOT NULL,
    "planId" TEXT,
    "planSessionId" TEXT,
    "title" TEXT NOT NULL,
    "durationMin" INTEGER,
    "distanceKm" DOUBLE PRECISION,
    "light" BOOLEAN NOT NULL DEFAULT false,
    "source" "WorkoutSource" NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Workout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkoutSet" (
    "id" TEXT NOT NULL,
    "workoutId" TEXT NOT NULL,
    "exerciseKey" TEXT NOT NULL,
    "exerciseName" TEXT NOT NULL,
    "setIndex" INTEGER NOT NULL,
    "reps" INTEGER,
    "weightKg" DOUBLE PRECISION,
    "durationSec" INTEGER,

    CONSTRAINT "WorkoutSet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkoutPlan_userId_active_idx" ON "WorkoutPlan"("userId", "active");

-- CreateIndex
CREATE INDEX "Workout_userId_date_idx" ON "Workout"("userId", "date");

-- CreateIndex
CREATE INDEX "WorkoutSet_workoutId_idx" ON "WorkoutSet"("workoutId");

-- CreateIndex
CREATE INDEX "WorkoutSet_exerciseKey_idx" ON "WorkoutSet"("exerciseKey");

-- AddForeignKey
ALTER TABLE "WorkoutPlan" ADD CONSTRAINT "WorkoutPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workout" ADD CONSTRAINT "Workout_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutSet" ADD CONSTRAINT "WorkoutSet_workoutId_fkey" FOREIGN KEY ("workoutId") REFERENCES "Workout"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Données : les séances notées par le dump (Item WORKOUT_LOG) deviennent des séances libres.
INSERT INTO "Workout" ("id", "userId", "date", "kind", "title", "durationMin", "source", "notes", "createdAt")
SELECT 'mig_' || md5(i."id"), i."userId",
  (COALESCE(i."date", i."createdAt") + interval '12 hours')::date, 'FREE', i."title",
  CASE WHEN (i."data"->>'durationMin') ~ '^[0-9]+$' THEN (i."data"->>'durationMin')::int END,
  'DUMP', NULLIF(i."data"->>'details', ''), i."createdAt"
FROM "Item" i
WHERE i."type" = 'WORKOUT_LOG'
ON CONFLICT DO NOTHING;
