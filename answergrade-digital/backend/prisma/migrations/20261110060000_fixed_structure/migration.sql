-- The question paper and each student sheet are stored in the fixed structure (docs/STRUCTURE.md).
ALTER TABLE "Exam" ADD COLUMN "examName" TEXT,
ADD COLUMN "totalMarks" DOUBLE PRECISION,
ADD COLUMN "path" JSONB,
ADD COLUMN "sectionIds" JSONB,
ADD COLUMN "paper" JSONB,
ADD COLUMN "checked" JSONB,
ADD COLUMN "published" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "filesKey" TEXT,
ADD COLUMN "jobProgress" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "jobStage" TEXT,
ADD COLUMN "jobError" TEXT;

ALTER TABLE "AnswerSheet" ADD COLUMN "sheet" JSONB,
ADD COLUMN "pages" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "progress" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "stage" TEXT,
ADD COLUMN "error" TEXT,
ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "AnswerSheet_examId_idx" ON "AnswerSheet"("examId");
