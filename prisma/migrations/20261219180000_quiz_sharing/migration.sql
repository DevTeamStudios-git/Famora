-- Quiz ownership and sharing: per-quiz rules for what other family members
-- may do (view, preview, host, duplicate, edit, manage). Missing rows mean
-- the default rule, so existing quizzes need no backfill.
-- RLS: supabase/migrations/20261219180100_quiz_sharing_rls.sql

-- CreateEnum
CREATE TYPE "quiz_share_action" AS ENUM ('VIEW', 'PREVIEW', 'HOST', 'DUPLICATE', 'EDIT', 'MANAGE');

-- CreateEnum
CREATE TYPE "quiz_share_scope" AS ENUM ('EVERYONE', 'OWNER', 'CUSTOM');

-- CreateTable
CREATE TABLE "quiz_shares" (
    "id" UUID NOT NULL,
    "quizId" UUID NOT NULL,
    "action" "quiz_share_action" NOT NULL,
    "scope" "quiz_share_scope" NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_share_members" (
    "id" UUID NOT NULL,
    "shareId" UUID NOT NULL,
    "memberId" UUID NOT NULL,

    CONSTRAINT "quiz_share_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quiz_shares_quizId_action_key" ON "quiz_shares"("quizId", "action");

-- CreateIndex
CREATE INDEX "quiz_share_members_memberId_idx" ON "quiz_share_members"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_share_members_shareId_memberId_key" ON "quiz_share_members"("shareId", "memberId");

-- AddForeignKey
ALTER TABLE "quiz_shares" ADD CONSTRAINT "quiz_shares_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_share_members" ADD CONSTRAINT "quiz_share_members_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "quiz_shares"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_share_members" ADD CONSTRAINT "quiz_share_members_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
