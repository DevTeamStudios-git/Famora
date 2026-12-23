-- The Shared section: documents, small code files and links. Only adds to the
-- schema. Its RLS and storage bucket are in supabase/migrations.

-- CreateEnum
CREATE TYPE "shared_post_type" AS ENUM ('DOCUMENT', 'CODE', 'LINK');

-- CreateEnum
CREATE TYPE "shared_category" AS ENUM ('DOCUMENTS', 'SCHOOL', 'HOME', 'PROJECTS', 'FUN', 'OTHER');

-- CreateEnum
CREATE TYPE "shared_audience" AS ENUM ('FAMILY', 'MEMBERS');

-- CreateTable
CREATE TABLE "shared_posts" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "authorMemberId" UUID,
    "type" "shared_post_type" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(2000),
    "category" "shared_category" NOT NULL DEFAULT 'OTHER',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "url" VARCHAR(2000),
    "blobId" UUID,
    "contentHash" VARCHAR(64) NOT NULL,
    "preview" JSONB,
    "imageBlobId" UUID,
    "audience" "shared_audience" NOT NULL DEFAULT 'FAMILY',
    "allowDownload" BOOLEAN NOT NULL DEFAULT true,
    "pinnedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(6),
    "deletedByMemberId" UUID,
    "moderated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "shared_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_post_audience" (
    "postId" UUID NOT NULL,
    "memberId" UUID NOT NULL,

    CONSTRAINT "shared_post_audience_pkey" PRIMARY KEY ("postId","memberId")
);

-- CreateTable
CREATE TABLE "shared_post_versions" (
    "id" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "blobId" UUID NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "uploadedAt" TIMESTAMPTZ(6) NOT NULL,
    "replacedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shared_post_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_drafts" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "type" "shared_post_type" NOT NULL,
    "storagePath" TEXT,
    "finalPath" TEXT,
    "fileName" VARCHAR(255),
    "url" VARCHAR(2000),
    "mimeType" VARCHAR(120),
    "size" INTEGER,
    "contentHash" VARCHAR(64),
    "title" VARCHAR(200),
    "preview" JSONB,
    "imagePath" TEXT,
    "imageMime" VARCHAR(40),
    "imageSize" INTEGER,
    "checkedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shared_posts_blobId_key" ON "shared_posts"("blobId");

-- CreateIndex
CREATE UNIQUE INDEX "shared_posts_imageBlobId_key" ON "shared_posts"("imageBlobId");

-- CreateIndex
CREATE INDEX "shared_posts_familyId_deletedAt_pinnedAt_createdAt_idx" ON "shared_posts"("familyId", "deletedAt", "pinnedAt", "createdAt");

-- CreateIndex
CREATE INDEX "shared_posts_familyId_contentHash_idx" ON "shared_posts"("familyId", "contentHash");

-- CreateIndex
CREATE INDEX "shared_posts_authorMemberId_idx" ON "shared_posts"("authorMemberId");

-- CreateIndex
CREATE INDEX "shared_posts_deletedByMemberId_idx" ON "shared_posts"("deletedByMemberId");

-- CreateIndex
CREATE INDEX "shared_posts_deletedAt_idx" ON "shared_posts"("deletedAt");

-- CreateIndex
CREATE INDEX "shared_post_audience_memberId_idx" ON "shared_post_audience"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "shared_post_versions_blobId_key" ON "shared_post_versions"("blobId");

-- CreateIndex
CREATE INDEX "shared_post_versions_postId_replacedAt_idx" ON "shared_post_versions"("postId", "replacedAt");

-- CreateIndex
CREATE INDEX "shared_post_versions_expiresAt_idx" ON "shared_post_versions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "shared_drafts_storagePath_key" ON "shared_drafts"("storagePath");

-- CreateIndex
CREATE INDEX "shared_drafts_familyId_createdAt_idx" ON "shared_drafts"("familyId", "createdAt");

-- CreateIndex
CREATE INDEX "shared_drafts_memberId_createdAt_idx" ON "shared_drafts"("memberId", "createdAt");

-- AddForeignKey
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_authorMemberId_fkey" FOREIGN KEY ("authorMemberId") REFERENCES "family_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_deletedByMemberId_fkey" FOREIGN KEY ("deletedByMemberId") REFERENCES "family_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_blobId_fkey" FOREIGN KEY ("blobId") REFERENCES "file_blobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_imageBlobId_fkey" FOREIGN KEY ("imageBlobId") REFERENCES "file_blobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_post_audience" ADD CONSTRAINT "shared_post_audience_postId_fkey" FOREIGN KEY ("postId") REFERENCES "shared_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_post_audience" ADD CONSTRAINT "shared_post_audience_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_post_versions" ADD CONSTRAINT "shared_post_versions_postId_fkey" FOREIGN KEY ("postId") REFERENCES "shared_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_post_versions" ADD CONSTRAINT "shared_post_versions_blobId_fkey" FOREIGN KEY ("blobId") REFERENCES "file_blobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_drafts" ADD CONSTRAINT "shared_drafts_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_drafts" ADD CONSTRAINT "shared_drafts_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A post is either a link or a file, never both and never neither.
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_link_or_file"
  CHECK (("type" = 'LINK' AND "url" IS NOT NULL AND "blobId" IS NULL)
      OR ("type" <> 'LINK' AND "url" IS NULL AND "blobId" IS NOT NULL));
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_url_scheme"
  CHECK ("url" IS NULL OR "url" ~* '^https?://');
ALTER TABLE "shared_posts" ADD CONSTRAINT "shared_posts_tags_limit"
  CHECK (cardinality("tags") <= 5);
