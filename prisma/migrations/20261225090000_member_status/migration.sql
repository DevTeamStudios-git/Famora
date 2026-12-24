-- Member status and each device's activity. Only adds to the schema.

-- CreateEnum
CREATE TYPE "status_mode" AS ENUM ('AUTOMATIC', 'AVAILABLE', 'BUSY', 'DND', 'AWAY');

-- AlterTable
ALTER TABLE "user_devices" ADD COLUMN     "foreground" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "heartbeatAt" TIMESTAMP(3),
ADD COLUMN     "installId" UUID,
ADD COLUMN     "platform" TEXT;

-- CreateTable
CREATE TABLE "member_statuses" (
    "memberId" UUID NOT NULL,
    "mode" "status_mode" NOT NULL DEFAULT 'AUTOMATIC',
    "emoji" VARCHAR(32),
    "message" VARCHAR(80),
    "clearsAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_statuses_pkey" PRIMARY KEY ("memberId")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_devices_userId_installId_key" ON "user_devices"("userId", "installId");

-- AddForeignKey
ALTER TABLE "member_statuses" ADD CONSTRAINT "member_statuses_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
