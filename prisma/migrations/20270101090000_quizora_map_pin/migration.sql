-- Quizora map pin slides. Additive only, so the version of the app running
-- during the deploy keeps working. A slide's right spot lives in its
-- "content" JSON; a player's pin in two new columns. No new tables: the quiz
-- tables stay server only (RLS unchanged).

-- AlterEnum
ALTER TYPE "quiz_question_type" ADD VALUE 'MAP_PIN';

-- AlterTable
ALTER TABLE "quiz_answers" ADD COLUMN     "pinX" DOUBLE PRECISION,
ADD COLUMN     "pinY" DOUBLE PRECISION;

-- A pin is a whole point inside the picture, or nothing.
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_pin_point"
  CHECK (("pinX" IS NULL AND "pinY" IS NULL) OR ("pinX" BETWEEN 0 AND 1 AND "pinY" BETWEEN 0 AND 1 AND "pinX" IS NOT NULL AND "pinY" IS NOT NULL));
