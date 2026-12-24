-- What chat needs to show a file without opening it. Only adds to the schema.

-- AlterTable
ALTER TABLE "file_blobs" ADD COLUMN     "durationMs" INTEGER,
ADD COLUMN     "excerpt" TEXT,
ADD COLUMN     "height" INTEGER,
ADD COLUMN     "pages" INTEGER,
ADD COLUMN     "posterPath" TEXT,
ADD COLUMN     "width" INTEGER;
