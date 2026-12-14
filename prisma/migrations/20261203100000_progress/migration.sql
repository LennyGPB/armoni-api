
-- CreateEnum
CREATE TYPE "XpSource" AS ENUM ('BRIEF_READ', 'CHECKIN', 'HABIT', 'MEAL_COOKED', 'TASK_DONE', 'READING', 'WORKOUT', 'BOOK_FINISHED', 'ENVELOPE_WEEK', 'SAVINGS_GOAL', 'TRIP', 'QUEST');

-- AlterEnum
ALTER TYPE "AiCallKind" ADD VALUE 'PROGRESS';

-- CreateTable
CREATE TABLE "XpEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" "XpSource" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "base" INTEGER NOT NULL,
    "bonus" INTEGER NOT NULL DEFAULT 0,
    "multiplier" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "amount" INTEGER NOT NULL,
    "backfill" BOOLEAN NOT NULL DEFAULT false,
    "label" TEXT,
    "revokedAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "XpEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProgress" (
    "userId" TEXT NOT NULL,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "level" INTEGER NOT NULL DEFAULT 1,
    "seenLevel" INTEGER NOT NULL DEFAULT 1,
    "startDay" DATE NOT NULL,
    "titles" JSONB NOT NULL DEFAULT '[]',
    "titlesKey" TEXT,
    "titlesTriedAt" TIMESTAMP(3),
    "accent" TEXT NOT NULL DEFAULT 'green',
    "backfilledAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProgress_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "UserBadge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserBadge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "metric" TEXT NOT NULL,
    "target" INTEGER NOT NULL,
    "xp" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "scope" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "XpEvent_userId_day_idx" ON "XpEvent"("userId", "day");

-- CreateIndex
CREATE INDEX "XpEvent_userId_seenAt_idx" ON "XpEvent"("userId", "seenAt");

-- CreateIndex
CREATE UNIQUE INDEX "XpEvent_userId_source_sourceKey_key" ON "XpEvent"("userId", "source", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "UserBadge_userId_key_key" ON "UserBadge"("userId", "key");

-- CreateIndex
CREATE INDEX "Quest_userId_weekStart_idx" ON "Quest"("userId", "weekStart");

-- AddForeignKey
ALTER TABLE "XpEvent" ADD CONSTRAINT "XpEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProgress" ADD CONSTRAINT "UserProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBadge" ADD CONSTRAINT "UserBadge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quest" ADD CONSTRAINT "Quest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

