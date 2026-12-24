export default function HomeView() {
  return (
    <>
      <main id="home" hidden>
        <div className="eyebrow">02 &nbsp; / &nbsp; Exam files</div>
        <div className="bar">
          <div>
            <h1>Upload papers</h1>
            <p id="classDisplay"></p>
          </div>
          <button id="editClass">Edit class</button>
        </div>
        <form id="upload" className="panel">
          <div className="fields">
            <label>
              Exam name (optional)
              <input
                name="name"
                placeholder="Defaults to question paper filename"
                maxLength="90"
              />
            </label>
            <label>
              Subject
              <select name="subject">
                <option value="general">General</option>
                <option value="math">Mathematics</option>
                <option value="science">Science</option>
                <option value="language">Language and writing</option>
                <option value="choice">Multiple choice</option>
              </select>
            </label>
          </div>
          <div className="files">
            <label>
              01 &nbsp; Question paper
              <input type="file" name="q" accept=".pdf" required />
            </label>
            <label>
              02 &nbsp; Official answer key
              <input type="file" name="k" accept=".pdf" required />
            </label>
          </div>
          <div className="fields countField">
            <label>
              Total questions (optional)
              <input
                id="questionCount"
                type="number"
                name="question_count"
                min="1"
                max="999"
                step="1"
                placeholder="e.g. 25"
                inputMode="numeric"
                aria-describedby="countHelp"
              />
            </label>
            <p className="muted" id="countHelp">
              For papers numbered 1 to N, enter the total on the question paper,
              including skipped questions. Count 3(a) and 3(b) once. Leave blank
              if numbering restarts or has gaps.
            </p>
          </div>
          <details>
            <summary>Capture settings</summary>
            <div className="fields">
              <label>
                Reading mode
                <select name="mode">
                  <option value="balanced">Balanced · two label readers</option>
                  <option value="detail">Detailed · extra image passes</option>
                  <option value="manual">PDF text and manual crops</option>
                </select>
              </label>
              <label>
                Question columns<select name="qcols"></select>
              </label>
              <label>
                Key columns<select name="kcols"></select>
              </label>
              <label>
                Student columns<select name="scols"></select>
              </label>
            </div>
            <div className="checks">
              <label>
                <input type="checkbox" name="straighten" defaultChecked /> Align
                photos
              </label>
              <label>
                <input type="checkbox" name="force_ocr" /> Force OCR on question
                and key
              </label>
              <label>
                <input type="checkbox" name="native_student" /> Use student PDF
                text if available
              </label>
            </div>
          </details>
          <div className="bar">
            <small>
              Up to 60 MiB and 100 pages per file. Stored on this computer.
            </small>
            <button className="primary" id="submit">
              Preview papers →
            </button>
          </div>
        </form>
        <div id="progress" className="panel" hidden></div>
        <h2>Saved exams and evaluations</h2>
        <div id="history"></div>
      </main>
    </>
  );
}
