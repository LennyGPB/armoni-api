-- Module Voyage : voyages, réservations, moments forts.
-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('IDEA', 'PLANNED');

-- CreateEnum
CREATE TYPE "BookingKind" AS ENUM ('FLIGHT', 'LODGING', 'ACTIVITY', 'TRANSPORT', 'OTHER');

-- AlterEnum
ALTER TYPE "AiCallKind" ADD VALUE 'TRAVEL';

-- CreateTable
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'IDEA',
    "period" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "notes" TEXT,
    "estimateMinor" INTEGER,
    "budgetMinor" INTEGER,
    "savingsGoalId" TEXT,
    "itinerary" JSONB NOT NULL DEFAULT '[]',
    "packing" JSONB NOT NULL DEFAULT '[]',
    "papers" JSONB NOT NULL DEFAULT '[]',
    "bookId" TEXT,
    "journal" TEXT,
    "liked" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripBooking" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "kind" "BookingKind" NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE,
    "time" TEXT,
    "reference" TEXT,
    "amountMinor" INTEGER,
    "currency" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripMoment" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripMoment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Trip_userId_status_idx" ON "Trip"("userId", "status");

-- CreateIndex
CREATE INDEX "TripBooking_tripId_idx" ON "TripBooking"("tripId");

-- CreateIndex
CREATE INDEX "TripMoment_tripId_idx" ON "TripMoment"("tripId");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripBooking" ADD CONSTRAINT "TripBooking_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripMoment" ADD CONSTRAINT "TripMoment_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Données : les idées de voyage notées par le dump (Item TRIP_IDEA) deviennent des voyages « idée ».
INSERT INTO "Trip" ("id", "userId", "title", "destination", "status", "period", "notes", "createdAt", "updatedAt")
SELECT 'mig_' || md5(i."id"), i."userId", i."title", i."title", 'IDEA',
  NULLIF(i."data"->>'period', ''), NULLIF(i."data"->>'notes', ''), i."createdAt", CURRENT_TIMESTAMP
FROM "Item" i
WHERE i."type" = 'TRIP_IDEA'
ON CONFLICT DO NOTHING;
