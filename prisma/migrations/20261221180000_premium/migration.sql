-- CreateTable
CREATE TABLE "PremiumAccess" (
    "userId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "productId" TEXT,
    "syncedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PremiumAccess_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "PremiumAccess" ADD CONSTRAINT "PremiumAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
