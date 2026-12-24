export default function StudentDialogView() {
  return (
    <>
      <dialog id="studentDialog" aria-labelledby="studentHeading">
        <form id="studentForm">
          <div className="eyebrow">Student details</div>
          <h2 id="studentHeading">Create student</h2>
          <label>
            Student name
            <input
              name="student"
              required
              maxLength="100"
              placeholder="Full name"
              autoFocus
            />
          </label>
          <label>
            Roll number
            <input name="roll" required maxLength="40" placeholder="e.g. 014" />
          </label>
          <label>
            Handwritten answer sheet (PDF)
            <input type="file" name="s" accept=".pdf" required />
          </label>
          <div id="studentError" role="status"></div>
          <div className="bar">
            <button type="button" id="cancelStudent">
              Cancel
            </button>
            <button className="primary" id="evaluate">
              Evaluate →
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
