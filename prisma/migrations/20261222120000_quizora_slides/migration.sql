-- Quizora slides (Famora Play prompt 8). Slides are rows of the existing
-- question tables with new types; everything here only adds to them, so the
-- version of the app running during the deploy keeps working. The tables'
-- RLS (server only) is unchanged.

-- AlterEnum
ALTER TYPE "quiz_question_type" ADD VALUE 'TITLE';
ALTER TYPE "quiz_question_type" ADD VALUE 'IMAGE';
ALTER TYPE "quiz_question_type" ADD VALUE 'POLL';
ALTER TYPE "quiz_question_type" ADD VALUE 'VIDEO';
ALTER TYPE "quiz_question_type" ADD VALUE 'PUZZLE';
ALTER TYPE "quiz_question_type" ADD VALUE 'LEADERBOARD';

-- AlterEnum
ALTER TYPE "quiz_session_state" ADD VALUE 'PRESENTING';

-- AlterTable
ALTER TABLE "quiz_questions" ADD COLUMN     "content" JSONB,
ADD COLUMN     "description" VARCHAR(600);

-- AlterTable
ALTER TABLE "quiz_question_options" ADD COLUMN     "description" VARCHAR(120),
ADD COLUMN     "imagePath" TEXT;

-- AlterTable
ALTER TABLE "quiz_sessions" ADD COLUMN     "slideState" JSONB;

-- AlterTable
ALTER TABLE "quiz_session_questions" ADD COLUMN     "content" JSONB,
ADD COLUMN     "description" VARCHAR(600);

-- AlterTable
ALTER TABLE "quiz_session_question_options" ADD COLUMN     "correctPosition" INTEGER,
ADD COLUMN     "description" VARCHAR(120),
ADD COLUMN     "imagePath" TEXT;

-- AlterTable
ALTER TABLE "quiz_answers" ALTER COLUMN "isCorrect" DROP NOT NULL;

-- AlterTable
ALTER TABLE "quiz_answer_selections" ADD COLUMN     "position" INTEGER;

-- The server validates what's inside (src/lib/validation/slides.ts); these
-- only guarantee the stored shape is a JSON object.
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_content_object"
  CHECK ("content" IS NULL OR jsonb_typeof("content") = 'object');
ALTER TABLE "quiz_session_questions" ADD CONSTRAINT "quiz_session_questions_content_object"
  CHECK ("content" IS NULL OR jsonb_typeof("content") = 'object');
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_slideState_object"
  CHECK ("slideState" IS NULL OR jsonb_typeof("slideState") = 'object');
