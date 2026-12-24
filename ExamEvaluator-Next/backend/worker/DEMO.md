# Paperbench teacher demo

Open start.bat in ExamEvaluator. Keep the console open. If the tab does not open, go to http://127.0.0.1:8765. Use the teacher login provided separately.

## Run an exam

1. Enter the school or college, class and section.
2. Upload the question paper and answer key. An exam name and total question count are optional. For the geography example in examples/teacher-demo, choose the first two PDFs and enter 5 questions, counting 2/a and 2/b together.
3. Scroll and zoom each paper independently. Use Edit question rows if you need to correct the detected labels or marks. Select Next page below the preview.
4. Choose Create student in the upper right. Enter the student's name and roll number and attach one handwritten PDF. For the example use 03-handwritten-student.pdf. Choose Evaluate.
5. Compare the three crops in each row. Enter the awarded marks and use Remarks to explain deductions. AI suggestions run one row at a time while this page is open. Click AI details to see the reading and reasoning. Use mark accepts a suggested score. The teacher makes the final decision.
6. Select Proceed below the rows. Totals use the teacher's saved scores. A partial result shows how many questions have marks. Select the student's name to view the original papers, per-question marks and remarks in a read-only report. Compare AI suggested marks with teacher marks. Download CSV for an individual student, or use Export class CSV at the top of Results for every student in the selected exam. Each student has one row. A blank AI field means there is no saved suggestion.
7. Close the report and select Back to students to mark another paper. Reopen a student from the Students page to edit marks and remarks or resume the AI queue. Use a different roll number for each student in the same exam.

## Saved demo

Open Demo - River geography from the saved evaluations list to see previously computed suggestions without waiting. It is an older single-student evaluation. Choose Proceed to view its result. New exams support multiple students under one pair of papers.

Sign out when finished. Keep the data folder and .teacher file private. Press Ctrl+C in the console to stop the server.
