-- Notebook: documents and quick notes, folders and labels, comments, pictures
-- and presence. Only adds to the schema; existing notes are not rewritten.

-- AlterTable
ALTER TABLE "notebook_pages" ADD COLUMN "textRev" INTEGER,
ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'document',
ADD COLUMN "props" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "notebook_page_versions" ADD COLUMN "fromRev" INTEGER,
ADD COLUMN "title" TEXT,
ADD COLUMN "name" TEXT;

-- CreateTable
CREATE TABLE "notebook_groups" (
    "id" UUID NOT NULL,
    "notebookId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notebook_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notebook_comments" (
    "id" UUID NOT NULL,
    "pageId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "parentId" UUID,
    "text" JSONB,
    "sealed" JSONB,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notebook_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notebook_media" (
    "id" UUID NOT NULL,
    "pageId" UUID NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    "lock" JSONB,
    "createdByMemberId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notebook_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notebook_presence" (
    "pageId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notebook_presence_pkey" PRIMARY KEY ("pageId", "memberId")
);

-- CreateIndex
CREATE INDEX "notebook_groups_notebookId_idx" ON "notebook_groups"("notebookId");
CREATE INDEX "notebook_comments_pageId_createdAt_idx" ON "notebook_comments"("pageId", "createdAt");
CREATE INDEX "notebook_media_pageId_idx" ON "notebook_media"("pageId");

-- AddForeignKey
ALTER TABLE "notebook_groups" ADD CONSTRAINT "notebook_groups_notebookId_fkey" FOREIGN KEY ("notebookId") REFERENCES "notebooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notebook_comments" ADD CONSTRAINT "notebook_comments_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "notebook_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notebook_media" ADD CONSTRAINT "notebook_media_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "notebook_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notebook_presence" ADD CONSTRAINT "notebook_presence_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "notebook_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
