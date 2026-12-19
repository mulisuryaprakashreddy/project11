-- While new papers are being read, the exam remembers what it was before and which upload folder is in flight,
-- so a server restart can put it back and remove the half-used folder.
ALTER TABLE "Exam" ADD COLUMN "prevStatus" TEXT,
ADD COLUMN "pendingFilesKey" TEXT;
