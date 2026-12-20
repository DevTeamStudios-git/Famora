-- Quizora custom avatars and host lobby lock (Famora Play prompt 7).
-- Avatars are option IDs validated by the server (src/lib/games/avatar);
-- the checks below only guarantee the stored shape is a JSON object.
-- RLS: supabase/migrations/20261220120100_quizora_avatars_rls.sql

-- AlterTable
ALTER TABLE "quiz_sessions" ADD COLUMN     "lobbyLocked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lobbyLockedAt" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "quiz_participants" ADD COLUMN     "avatarConfig" JSONB;

ALTER TABLE "quiz_participants" ADD CONSTRAINT "quiz_participants_avatarConfig_object"
  CHECK ("avatarConfig" IS NULL OR jsonb_typeof("avatarConfig") = 'object');

-- CreateTable
CREATE TABLE "player_avatars" (
    "id" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_avatars_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "player_avatars_config_object" CHECK (jsonb_typeof("config") = 'object')
);

-- CreateIndex
CREATE UNIQUE INDEX "player_avatars_memberId_key" ON "player_avatars"("memberId");

-- AddForeignKey
ALTER TABLE "player_avatars" ADD CONSTRAINT "player_avatars_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
