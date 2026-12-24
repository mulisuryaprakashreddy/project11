-- CreateTable
CREATE TABLE "Evaluation" (
    "id" VARCHAR(16) NOT NULL,
    "examId" VARCHAR(16),
    "options" JSONB NOT NULL,
    "hasStudent" BOOLEAN NOT NULL,
    "status" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "state" JSONB,
    "advice" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Evaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRecord" (
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportRecord_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "Evaluation_examId_idx" ON "Evaluation"("examId");

-- AddForeignKey
ALTER TABLE "Evaluation" ADD CONSTRAINT "Evaluation_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Evaluation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
