-- CreateEnum
CREATE TYPE "ModuleKey" AS ENUM ('READING', 'FOOD', 'TRAVEL', 'SPORT', 'ROUTINES', 'BUDGET');

-- CreateEnum
CREATE TYPE "ItemType" AS ENUM ('TASK', 'NOTE', 'EXPENSE', 'SHOPPING_ITEM', 'READING_LOG', 'WORKOUT_LOG', 'MEAL', 'HABIT_CHECK', 'TRIP_IDEA');

-- CreateEnum
CREATE TYPE "DumpInputType" AS ENUM ('TEXT', 'VOICE', 'PHOTO');

-- CreateEnum
CREATE TYPE "DumpStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'FAILED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "timeZone" TEXT;

-- CreateTable
CREATE TABLE "Item" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "ItemType" NOT NULL,
    "module" "ModuleKey",
    "title" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "status" TEXT,
    "date" TIMESTAMP(3),
    "sourceDumpId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dump" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "input" TEXT NOT NULL,
    "inputType" "DumpInputType" NOT NULL DEFAULT 'TEXT',
    "proposedActions" JSONB NOT NULL DEFAULT '[]',
    "rawOutput" JSONB,
    "status" "DumpStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "costUsd" DECIMAL(10,6),
    "latencyMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Dump_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Item_userId_module_type_idx" ON "Item"("userId", "module", "type");

-- CreateIndex
CREATE INDEX "Item_sourceDumpId_idx" ON "Item"("sourceDumpId");

-- CreateIndex
CREATE INDEX "Dump_userId_createdAt_idx" ON "Dump"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_sourceDumpId_fkey" FOREIGN KEY ("sourceDumpId") REFERENCES "Dump"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dump" ADD CONSTRAINT "Dump_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

