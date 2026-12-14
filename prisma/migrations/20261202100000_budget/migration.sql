-- Module Budget : dépenses, enveloppes, abonnements, épargne, mémoire des commerçants, taux de change.
-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('groceries', 'food', 'leisure', 'transport', 'housing', 'subscriptions', 'shopping', 'health', 'travel', 'gifts', 'other');

-- CreateEnum
CREATE TYPE "ExpenseKind" AS ENUM ('EXPENSE', 'REFUND');

-- CreateEnum
CREATE TYPE "ExpenseSource" AS ENUM ('DUMP', 'MANUAL', 'SUBSCRIPTION');

-- CreateEnum
CREATE TYPE "BudgetPeriod" AS ENUM ('WEEK', 'MONTH');

-- AlterEnum
ALTER TYPE "AiCallKind" ADD VALUE 'BUDGET_SUMMARY';

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" "ExpenseKind" NOT NULL DEFAULT 'EXPENSE',
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "mainMinor" INTEGER NOT NULL,
    "mainCurrency" TEXT NOT NULL,
    "rate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "category" "ExpenseCategory" NOT NULL,
    "label" TEXT NOT NULL,
    "merchantKey" TEXT,
    "source" "ExpenseSource" NOT NULL,
    "subscriptionId" TEXT,
    "chargeMonth" TEXT,
    "tripId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetEnvelope" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "period" "BudgetPeriod" NOT NULL,
    "category" "ExpenseCategory",
    "amountMinor" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetEnvelope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "dayOfMonth" INTEGER NOT NULL,
    "category" "ExpenseCategory" NOT NULL DEFAULT 'subscriptions',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "startMonth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavingsGoal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "targetMinor" INTEGER NOT NULL,
    "deadline" DATE,
    "tripId" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavingsGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavingsDeposit" (
    "id" TEXT NOT NULL,
    "goalId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "source" "ExpenseSource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavingsDeposit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MerchantCategory" (
    "userId" TEXT NOT NULL,
    "merchantKey" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchantCategory_pkey" PRIMARY KEY ("userId","merchantKey")
);

-- CreateTable
CREATE TABLE "FxRate" (
    "date" DATE NOT NULL,
    "base" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "rate" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("date","base","quote")
);

-- CreateTable
CREATE TABLE "BudgetSummary" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "figures" JSONB NOT NULL,
    "text" TEXT NOT NULL,
    "aiCallId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetSummary_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Expense_userId_date_idx" ON "Expense"("userId", "date");

-- CreateIndex
CREATE INDEX "Expense_userId_category_date_idx" ON "Expense"("userId", "category", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_subscriptionId_chargeMonth_key" ON "Expense"("subscriptionId", "chargeMonth");

-- CreateIndex
CREATE INDEX "BudgetEnvelope_userId_idx" ON "BudgetEnvelope"("userId");

-- CreateIndex
CREATE INDEX "Subscription_userId_active_idx" ON "Subscription"("userId", "active");

-- CreateIndex
CREATE INDEX "SavingsGoal_userId_archived_idx" ON "SavingsGoal"("userId", "archived");

-- CreateIndex
CREATE INDEX "SavingsDeposit_goalId_idx" ON "SavingsDeposit"("goalId");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetSummary_userId_month_key" ON "BudgetSummary"("userId", "month");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetEnvelope" ADD CONSTRAINT "BudgetEnvelope_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavingsGoal" ADD CONSTRAINT "SavingsGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavingsDeposit" ADD CONSTRAINT "SavingsDeposit_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "SavingsGoal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantCategory" ADD CONSTRAINT "MerchantCategory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Données : les dépenses notées par le dump (Item EXPENSE) deviennent des « Expense ».
-- Devise principale : celle du module Budget, sinon EUR. Une dépense dans une autre devise
-- garde son montant d'origine ; faute de taux historique, elle est reprise au taux 1.
INSERT INTO "Expense" ("id", "userId", "date", "kind", "amountMinor", "currency", "mainMinor", "mainCurrency", "rate", "category", "label", "source", "createdAt")
SELECT
  'mig_' || md5(i."id"), i."userId",
  (COALESCE(i."date", i."createdAt") + interval '12 hours')::date,
  'EXPENSE',
  round((i."data"->>'amount')::numeric * 100)::int,
  COALESCE(i."data"->>'currency', 'EUR'),
  round((i."data"->>'amount')::numeric * 100)::int,
  COALESCE(m."settings"->>'currency', 'EUR'),
  1,
  (CASE COALESCE(i."data"->>'category', 'other')
     WHEN 'bills' THEN 'housing'
     WHEN 'groceries' THEN 'groceries' WHEN 'food' THEN 'food' WHEN 'leisure' THEN 'leisure'
     WHEN 'transport' THEN 'transport' WHEN 'housing' THEN 'housing'
     WHEN 'subscriptions' THEN 'subscriptions' WHEN 'shopping' THEN 'shopping'
     WHEN 'health' THEN 'health' WHEN 'travel' THEN 'travel' WHEN 'gifts' THEN 'gifts'
     ELSE 'other' END)::"ExpenseCategory",
  i."title", 'DUMP', i."createdAt"
FROM "Item" i
LEFT JOIN "UserModule" m ON m."userId" = i."userId" AND m."key" = 'BUDGET'
WHERE i."type" = 'EXPENSE' AND (i."data"->>'amount') ~ '^[0-9]+(\.[0-9]+)?$'
ON CONFLICT DO NOTHING;
