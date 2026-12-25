-- Personal tools (Calculator, Clock, shared settings). Only adds to the schema.

-- CreateTable
CREATE TABLE "tool_records" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "tool" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "data" JSONB NOT NULL,
    "rev" INTEGER NOT NULL,
    "editedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_records_pkey" PRIMARY KEY ("userId","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tool_records_userId_rev_key" ON "tool_records"("userId", "rev");

-- AddForeignKey
ALTER TABLE "tool_records" ADD CONSTRAINT "tool_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

