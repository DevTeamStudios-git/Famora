-- Famora Play (Quizora): quizzes, live game sessions, participants and answers.
-- RLS, grants, permissions and realtime policies: supabase/migrations/20261218120100_famora_play_rls.sql

-- CreateEnum
CREATE TYPE "quiz_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "quiz_question_type" AS ENUM ('SINGLE_CHOICE', 'TRUE_FALSE', 'MULTIPLE_SELECT');

-- CreateEnum
CREATE TYPE "quiz_session_state" AS ENUM ('LOBBY', 'QUESTION_ACTIVE', 'ANSWER_REVEAL', 'LEADERBOARD', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "quiz_participant_status" AS ENUM ('ACTIVE', 'DISCONNECTED', 'LEFT');

-- CreateTable
CREATE TABLE "quiz_categories" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "createdByMemberId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quizzes" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "createdByMemberId" UUID,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(600),
    "category" VARCHAR(40) NOT NULL DEFAULT 'GENERAL_KNOWLEDGE',
    "language" VARCHAR(8) NOT NULL DEFAULT 'en',
    "coverImagePath" TEXT,
    "accentColor" VARCHAR(16),
    "status" "quiz_status" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMPTZ(6),
    "deletedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quizzes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_questions" (
    "id" UUID NOT NULL,
    "quizId" UUID NOT NULL,
    "type" "quiz_question_type" NOT NULL DEFAULT 'SINGLE_CHOICE',
    "prompt" VARCHAR(500) NOT NULL,
    "explanation" VARCHAR(1000),
    "imagePath" TEXT,
    "timeLimitSeconds" INTEGER NOT NULL DEFAULT 20,
    "points" INTEGER NOT NULL DEFAULT 1000,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_question_options" (
    "id" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "text" VARCHAR(200) NOT NULL,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,

    CONSTRAINT "quiz_question_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_sessions" (
    "id" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "quizId" UUID,
    "hostMemberId" UUID,
    "code" VARCHAR(6) NOT NULL,
    "quizTitle" VARCHAR(120) NOT NULL,
    "state" "quiz_session_state" NOT NULL DEFAULT 'LOBBY',
    "stateVersion" INTEGER NOT NULL DEFAULT 0,
    "currentIndex" INTEGER NOT NULL DEFAULT -1,
    "questionCount" INTEGER NOT NULL DEFAULT 0,
    "settings" JSONB NOT NULL,
    "questionStartedAt" TIMESTAMPTZ(6),
    "questionEndsAt" TIMESTAMPTZ(6),
    "phaseEndsAt" TIMESTAMPTZ(6),
    "pausedAt" TIMESTAMPTZ(6),
    "hostLastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_session_questions" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "sourceQuestionId" UUID,
    "position" INTEGER NOT NULL,
    "type" "quiz_question_type" NOT NULL,
    "prompt" VARCHAR(500) NOT NULL,
    "explanation" VARCHAR(1000),
    "imagePath" TEXT,
    "timeLimitSeconds" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "startedAt" TIMESTAMPTZ(6),
    "endsAt" TIMESTAMPTZ(6),
    "revealedAt" TIMESTAMPTZ(6),

    CONSTRAINT "quiz_session_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_session_question_options" (
    "id" UUID NOT NULL,
    "sessionQuestionId" UUID NOT NULL,
    "sourceOptionId" UUID,
    "text" VARCHAR(200) NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "quiz_session_question_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_participants" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "displayNameSnapshot" VARCHAR(120) NOT NULL,
    "avatarPathSnapshot" TEXT,
    "gameName" VARCHAR(40),
    "avatarToken" VARCHAR(32) NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "answeredCount" INTEGER NOT NULL DEFAULT 0,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "maxStreak" INTEGER NOT NULL DEFAULT 0,
    "totalResponseMs" INTEGER NOT NULL DEFAULT 0,
    "rank" INTEGER,
    "previousRank" INTEGER,
    "status" "quiz_participant_status" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMPTZ(6),

    CONSTRAINT "quiz_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_answers" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "participantId" UUID NOT NULL,
    "sessionQuestionId" UUID NOT NULL,
    "submittedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responseMs" INTEGER NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "points" INTEGER NOT NULL,
    "scoredAt" TIMESTAMPTZ(6),

    CONSTRAINT "quiz_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_answer_selections" (
    "answerId" UUID NOT NULL,
    "optionId" UUID NOT NULL,

    CONSTRAINT "quiz_answer_selections_pkey" PRIMARY KEY ("answerId","optionId")
);

-- CreateIndex
CREATE UNIQUE INDEX "quiz_categories_familyId_name_key" ON "quiz_categories"("familyId", "name");

-- CreateIndex
CREATE INDEX "quizzes_familyId_status_updatedAt_idx" ON "quizzes"("familyId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "quizzes_createdByMemberId_idx" ON "quizzes"("createdByMemberId");

-- CreateIndex
CREATE INDEX "quiz_questions_quizId_position_idx" ON "quiz_questions"("quizId", "position");

-- CreateIndex
CREATE INDEX "quiz_question_options_questionId_position_idx" ON "quiz_question_options"("questionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_sessions_code_key" ON "quiz_sessions"("code");

-- CreateIndex
CREATE INDEX "quiz_sessions_familyId_state_idx" ON "quiz_sessions"("familyId", "state");

-- CreateIndex
CREATE INDEX "quiz_sessions_familyId_completedAt_idx" ON "quiz_sessions"("familyId", "completedAt");

-- CreateIndex
CREATE INDEX "quiz_sessions_quizId_idx" ON "quiz_sessions"("quizId");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_session_questions_sessionId_position_key" ON "quiz_session_questions"("sessionId", "position");

-- CreateIndex
CREATE INDEX "quiz_session_question_options_sessionQuestionId_position_idx" ON "quiz_session_question_options"("sessionQuestionId", "position");

-- CreateIndex
CREATE INDEX "quiz_participants_memberId_idx" ON "quiz_participants"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_participants_sessionId_memberId_key" ON "quiz_participants"("sessionId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_participants_sessionId_gameName_key" ON "quiz_participants"("sessionId", "gameName");

-- CreateIndex
CREATE INDEX "quiz_answers_sessionQuestionId_idx" ON "quiz_answers"("sessionQuestionId");

-- CreateIndex
CREATE INDEX "quiz_answers_sessionId_idx" ON "quiz_answers"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_answers_participantId_sessionQuestionId_key" ON "quiz_answers"("participantId", "sessionQuestionId");

-- CreateIndex
CREATE INDEX "quiz_answer_selections_optionId_idx" ON "quiz_answer_selections"("optionId");

-- AddForeignKey
ALTER TABLE "quiz_categories" ADD CONSTRAINT "quiz_categories_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_categories" ADD CONSTRAINT "quiz_categories_createdByMemberId_fkey" FOREIGN KEY ("createdByMemberId") REFERENCES "family_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_createdByMemberId_fkey" FOREIGN KEY ("createdByMemberId") REFERENCES "family_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_question_options" ADD CONSTRAINT "quiz_question_options_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "quiz_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "quizzes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_hostMemberId_fkey" FOREIGN KEY ("hostMemberId") REFERENCES "family_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_session_questions" ADD CONSTRAINT "quiz_session_questions_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "quiz_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_session_question_options" ADD CONSTRAINT "quiz_session_question_options_sessionQuestionId_fkey" FOREIGN KEY ("sessionQuestionId") REFERENCES "quiz_session_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_participants" ADD CONSTRAINT "quiz_participants_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "quiz_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_participants" ADD CONSTRAINT "quiz_participants_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "family_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "quiz_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "quiz_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_sessionQuestionId_fkey" FOREIGN KEY ("sessionQuestionId") REFERENCES "quiz_session_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answer_selections" ADD CONSTRAINT "quiz_answer_selections_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "quiz_answers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answer_selections" ADD CONSTRAINT "quiz_answer_selections_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "quiz_session_question_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Safety-floor constraints (the application validates first; these stop
-- corrupted or forged values even if an application bug slips through).
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_code_format"
  CHECK ("code" ~ '^[2-9A-HJKMNP-Z]{6}$');
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_counters_check"
  CHECK ("stateVersion" >= 0 AND "currentIndex" >= -1 AND "questionCount" >= 0);
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_limits_check"
  CHECK ("timeLimitSeconds" BETWEEN 5 AND 120 AND "points" BETWEEN 0 AND 2000 AND "position" >= 0);
ALTER TABLE "quiz_session_questions" ADD CONSTRAINT "quiz_session_questions_limits_check"
  CHECK ("timeLimitSeconds" BETWEEN 5 AND 120 AND "points" BETWEEN 0 AND 2000 AND "position" >= 0);
ALTER TABLE "quiz_participants" ADD CONSTRAINT "quiz_participants_counters_check"
  CHECK ("score" >= 0 AND "correctCount" >= 0 AND "incorrectCount" >= 0 AND "answeredCount" >= 0
     AND "streak" >= 0 AND "maxStreak" >= "streak" AND "totalResponseMs" >= 0);
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_values_check"
  CHECK ("responseMs" >= 0 AND "points" BETWEEN 0 AND 10000);
