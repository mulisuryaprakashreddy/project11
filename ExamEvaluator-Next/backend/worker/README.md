# ExamEvaluator

The source package includes the web interface, Python backend, model adapters, tests and setup scripts. No saved exams, account files, runtime binaries or model weights are included.

## Running on another Windows laptop

Use 64-bit Python 3.12. For full functionality, copy these resources from the original ExamEvaluator folder into the same relative paths before running setup.

- `models/` contains the five OCR and layout models and labels. The file `models.json` lists their checksums.
- `digit_shapes.npz`, `number_lab/digits.onnx`, `number_lab/sequence.onnx` and `number_lab/fusion.json` support handwritten number recognition.
- The optional `local_ai/` directory contains the 4B vision model and Windows runtime. Without that directory, the suggestion feature uses local Ollama with the model installed by `setup-suggestions.bat`.

Run `setup.bat` in this directory. It verifies model files and runs tests. Then run `.venv\Scripts\python.exe teacher.py` once to generate a new password for the username `teacher`. Save that password privately.

Run `start.bat` and open http://127.0.0.1:8765. Enter class details, upload the question paper and key, and preview both papers. Select Next page, then Create student to enter a name, roll number and handwritten PDF. Mark each question and enter remarks. Select Proceed and click a student to view the read-only report. See DEMO.md for instructions.

For code inspection without model files, install the dependencies in requirements.txt separately. Model verification and the full test suite require the assets listed above.
