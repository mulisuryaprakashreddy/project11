-- A university is the new top level, above campus and college. It is placed first so a list ordered by kind runs top-down.
-- Keep this file to the one statement: a new enum value cannot be used in the transaction that adds it.
ALTER TYPE "AcademicKind" ADD VALUE 'UNIVERSITY' BEFORE 'CAMPUS';
