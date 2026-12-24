export default function ResultsView() {
  return (
    <>
      <main id="results" className="listing" hidden>
        <div className="eyebrow">06 &nbsp; / &nbsp; Student results</div>
        <div className="bar">
          <div>
            <h1 id="resultsTitle">Student results</h1>
            <p id="resultsInfo"></p>
          </div>
          <div className="group">
            <button id="manageStudents">Back to students</button>
            <button className="primary" id="exportClass">
              Export class CSV
            </button>
          </div>
        </div>
        <p>
          Select a student to view all three papers, marks and remarks. Unmarked
          questions are excluded from the subtotal.
        </p>
        <div className="listFrame">
          <table>
            <thead>
              <tr>
                <th>Roll no.</th>
                <th>Student name</th>
                <th>Status</th>
                <th>Total marks</th>
              </tr>
            </thead>
            <tbody id="resultsRows"></tbody>
          </table>
          <div className="empty" id="resultsEmpty">
            <p>No students yet. Go back to students to add one.</p>
          </div>
        </div>
      </main>
    </>
  );
}
