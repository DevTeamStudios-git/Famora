-- Chosen and random names at tables, players taken out of a quiz, and each
-- host's blocked players. Only adds to the schema.

-- AlterTable
ALTER TABLE "quiz_participants" ADD COLUMN     "removedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "game_tables" ADD COLUMN     "randomNames" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "game_seats" ADD COLUMN     "disguised" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "game_blocks" (
    "id" UUID NOT NULL,
    "hostMemberId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "game_blocks_memberId_idx" ON "game_blocks"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "game_blocks_hostMemberId_memberId_key" ON "game_blocks"("hostMemberId", "memberId");

-- AddForeignKey
ALTER TABLE "game_blocks" ADD CONSTRAINT "game_blocks_hostMemberId_fkey" FOREIGN KEY ("hostMemberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_blocks" ADD CONSTRAINT "game_blocks_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

