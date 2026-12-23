-- Playroom tables: the shared core for turn-based games (Chess, UNO).
-- New tables only; nothing existing changes and no backfill is needed.
-- RLS: supabase/migrations/20261224120100_family_game_tables_rls.sql

-- CreateEnum
CREATE TYPE "table_game" AS ENUM ('CHESS', 'UNO');

-- CreateEnum
CREATE TYPE "game_table_status" AS ENUM ('LOBBY', 'ACTIVE', 'FINISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "game_seat_status" AS ENUM ('SEATED', 'LEFT', 'REMOVED');

-- CreateEnum
CREATE TYPE "game_seat_outcome" AS ENUM ('WIN', 'LOSS', 'DRAW');

-- CreateEnum
CREATE TYPE "game_invitation_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- CreateTable
CREATE TABLE "game_tables" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "game" "table_game" NOT NULL,
    "code" VARCHAR(6) NOT NULL,
    "hostMemberId" UUID,
    "status" "game_table_status" NOT NULL DEFAULT 'LOBBY',
    "maxSeats" INTEGER NOT NULL,
    "settings" JSONB NOT NULL,
    "allowSpectators" BOOLEAN NOT NULL DEFAULT true,
    "stateVersion" INTEGER NOT NULL DEFAULT 0,
    "moveCount" INTEGER NOT NULL DEFAULT 0,
    "turnSeats" INTEGER[],
    "deadlineAt" TIMESTAMPTZ(6),
    "result" JSONB,
    "rematchOfId" UUID,
    "startedAt" TIMESTAMPTZ(6),
    "finishedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_seats" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "seat" INTEGER,
    "status" "game_seat_status" NOT NULL DEFAULT 'SEATED',
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "displayName" VARCHAR(120) NOT NULL,
    "avatarPath" TEXT,
    "avatarConfig" JSONB,
    "score" INTEGER NOT NULL DEFAULT 0,
    "outcome" "game_seat_outcome",
    "missedTurns" INTEGER NOT NULL DEFAULT 0,
    "lastReaction" VARCHAR(20),
    "lastReactionAt" TIMESTAMPTZ(6),
    "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_seats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_invitations" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "invitedByMemberId" UUID,
    "status" "game_invitation_status" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMPTZ(6),

    CONSTRAINT "game_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_moves" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "seat" INTEGER,
    "moveId" UUID,
    "type" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_states" (
    "tableId" UUID NOT NULL,
    "state" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_states_pkey" PRIMARY KEY ("tableId")
);

-- CreateIndex
CREATE UNIQUE INDEX "game_tables_code_key" ON "game_tables"("code");

-- CreateIndex
CREATE UNIQUE INDEX "game_tables_rematchOfId_key" ON "game_tables"("rematchOfId");

-- CreateIndex
CREATE INDEX "game_tables_familyId_status_idx" ON "game_tables"("familyId", "status");

-- CreateIndex
CREATE INDEX "game_tables_familyId_finishedAt_idx" ON "game_tables"("familyId", "finishedAt");

-- CreateIndex
CREATE INDEX "game_tables_hostMemberId_idx" ON "game_tables"("hostMemberId");

-- CreateIndex
CREATE INDEX "game_seats_memberId_status_idx" ON "game_seats"("memberId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "game_seats_tableId_memberId_key" ON "game_seats"("tableId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "game_seats_tableId_seat_key" ON "game_seats"("tableId", "seat");

-- CreateIndex
CREATE INDEX "game_invitations_memberId_status_idx" ON "game_invitations"("memberId", "status");

-- CreateIndex
CREATE INDEX "game_invitations_invitedByMemberId_idx" ON "game_invitations"("invitedByMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "game_invitations_tableId_memberId_key" ON "game_invitations"("tableId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "game_moves_tableId_sequence_key" ON "game_moves"("tableId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "game_moves_tableId_moveId_key" ON "game_moves"("tableId", "moveId");

-- AddForeignKey
ALTER TABLE "game_tables" ADD CONSTRAINT "game_tables_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_tables" ADD CONSTRAINT "game_tables_hostMemberId_fkey" FOREIGN KEY ("hostMemberId") REFERENCES "family_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_tables" ADD CONSTRAINT "game_tables_rematchOfId_fkey" FOREIGN KEY ("rematchOfId") REFERENCES "game_tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_seats" ADD CONSTRAINT "game_seats_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "game_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_seats" ADD CONSTRAINT "game_seats_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_invitations" ADD CONSTRAINT "game_invitations_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "game_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_invitations" ADD CONSTRAINT "game_invitations_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_invitations" ADD CONSTRAINT "game_invitations_invitedByMemberId_fkey" FOREIGN KEY ("invitedByMemberId") REFERENCES "family_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_moves" ADD CONSTRAINT "game_moves_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "game_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_states" ADD CONSTRAINT "game_states_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "game_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Rules the app relies on, enforced here as well.
ALTER TABLE "game_tables" ADD CONSTRAINT "game_tables_code_format"
  CHECK ("code" ~ '^[2-9A-HJKMNP-Z]{6}$');
ALTER TABLE "game_tables" ADD CONSTRAINT "game_tables_counters_check"
  CHECK ("maxSeats" BETWEEN 2 AND 10 AND "stateVersion" >= 0 AND "moveCount" >= 0);
ALTER TABLE "game_seats" ADD CONSTRAINT "game_seats_values_check"
  CHECK (("seat" IS NULL OR "seat" BETWEEN 0 AND 9) AND "missedTurns" >= 0
     AND ("status" <> 'SEATED' OR "seat" IS NOT NULL));
ALTER TABLE "game_moves" ADD CONSTRAINT "game_moves_counters_check"
  CHECK ("sequence" >= 1 AND "version" >= 1);
