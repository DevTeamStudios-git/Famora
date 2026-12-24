-- AlterTable
ALTER TABLE "user_settings" ADD COLUMN     "notificationsJson" JSONB;

-- AlterTable
ALTER TABLE "conversation_members" ADD COLUMN     "mutedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "groupKey" TEXT;

-- CreateTable
CREATE TABLE "message_mentions" (
    "messageId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "message_mentions_pkey" PRIMARY KEY ("messageId","memberId")
);

-- CreateIndex
CREATE INDEX "message_mentions_memberId_idx" ON "message_mentions"("memberId");

-- CreateIndex
CREATE INDEX "notifications_userId_groupKey_idx" ON "notifications"("userId", "groupKey");

-- AddForeignKey
ALTER TABLE "message_mentions" ADD CONSTRAINT "message_mentions_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_mentions" ADD CONSTRAINT "message_mentions_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
