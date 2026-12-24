-- AlterEnum
ALTER TYPE "notification_channel" ADD VALUE 'PUSH';

-- AlterTable
ALTER TABLE "user_devices" ADD COLUMN     "pushEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pushToken" TEXT;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "pushOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "push_outbox" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "notificationId" UUID,
    "tag" TEXT,
    "sentTo" UUID[] DEFAULT ARRAY[]::UUID[],
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "push_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "push_outbox_nextAttemptAt_idx" ON "push_outbox"("nextAttemptAt");

-- CreateIndex
CREATE INDEX "push_outbox_notificationId_idx" ON "push_outbox"("notificationId");

-- CreateIndex
CREATE INDEX "push_outbox_userId_idx" ON "push_outbox"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "user_devices_pushToken_key" ON "user_devices"("pushToken");

-- AddForeignKey
ALTER TABLE "push_outbox" ADD CONSTRAINT "push_outbox_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_outbox" ADD CONSTRAINT "push_outbox_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

