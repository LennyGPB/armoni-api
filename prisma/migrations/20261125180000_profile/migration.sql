-- CreateEnum
CREATE TYPE "Tone" AS ENUM ('COACH', 'BUDDY', 'SAGE', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "AiCallKind" AS ENUM ('DUMP', 'PROFILE');

-- CreateTable
CREATE TABLE "UserProfile" (
    "userId" TEXT NOT NULL,
    "identityTags" TEXT[],
    "identity" TEXT,
    "aspirations" TEXT[],
    "interests" TEXT[],
    "rhythm" JSONB NOT NULL DEFAULT '{}',
    "tone" "Tone" NOT NULL DEFAULT 'BUDDY',
    "aiSummary" TEXT,
    "startTitle" TEXT,
    "onboardingStep" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "UserModule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" "ModuleKey" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserModule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileSuggestion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "proposedValue" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "sourceDumpId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiCall" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "kind" "AiCallKind" NOT NULL,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "cacheReadTokens" INTEGER,
    "cacheWriteTokens" INTEGER,
    "costUsd" DECIMAL(10,6),
    "latencyMs" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiCall_pkey" PRIMARY KEY ("id")
);

-- AlterTable : lien Dump → AiCall
ALTER TABLE "Dump" ADD COLUMN "aiCallId" TEXT;

-- Migration des données : le coût des dumps existants passe dans AiCall
INSERT INTO "AiCall" ("id", "userId", "kind", "model", "inputTokens", "outputTokens", "costUsd", "latencyMs", "createdAt")
SELECT 'mig_' || "id", "userId", 'DUMP', "model", "inputTokens", "outputTokens", "costUsd", "latencyMs", "createdAt"
FROM "Dump"
WHERE "model" IS NOT NULL;

UPDATE "Dump" SET "aiCallId" = 'mig_' || "id" WHERE "model" IS NOT NULL;

-- AlterTable : les colonnes de coût quittent Dump
ALTER TABLE "Dump" DROP COLUMN "costUsd",
DROP COLUMN "inputTokens",
DROP COLUMN "latencyMs",
DROP COLUMN "model",
DROP COLUMN "outputTokens";

-- Les comptes existants (sans profil) repassent par le nouvel onboarding
UPDATE "User" SET "onboardedAt" = NULL;

-- CreateIndex
CREATE UNIQUE INDEX "UserModule_userId_key_key" ON "UserModule"("userId", "key");

-- CreateIndex
CREATE INDEX "ProfileSuggestion_userId_status_idx" ON "ProfileSuggestion"("userId", "status");

-- CreateIndex
CREATE INDEX "AiCall_kind_createdAt_idx" ON "AiCall"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "AiCall_userId_createdAt_idx" ON "AiCall"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Dump_aiCallId_key" ON "Dump"("aiCallId");

-- AddForeignKey
ALTER TABLE "Dump" ADD CONSTRAINT "Dump_aiCallId_fkey" FOREIGN KEY ("aiCallId") REFERENCES "AiCall"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserModule" ADD CONSTRAINT "UserModule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileSuggestion" ADD CONSTRAINT "ProfileSuggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileSuggestion" ADD CONSTRAINT "ProfileSuggestion_sourceDumpId_fkey" FOREIGN KEY ("sourceDumpId") REFERENCES "Dump"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiCall" ADD CONSTRAINT "AiCall_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

