export default function RosterView() {
  return (
    <>
      <main id="roster" className="listing" hidden>
        <div className="eyebrow">04 &nbsp; / &nbsp; Student papers</div>
        <div className="bar">
          <div>
            <h1>Students</h1>
            <p id="rosterInfo"></p>
          </div>
          <button className="primary" id="createStudent">
            + Create student
          </button>
        </div>
        <div className="listFrame">
          <table>
            <thead>
              <tr>
                <th>Roll no.</th>
                <th>Student name</th>
                <th>Status</th>
                <th>Marks</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody id="rosterRows"></tbody>
          </table>
          <div className="empty" id="rosterEmpty">
            <h2>Add your first student</h2>
            <p>Choose Create student to upload a handwritten answer sheet.</p>
          </div>
        </div>
        <div className="panel" hidden id="rosterProgress" role="status"></div>
        <div className="bar bottomNav">
          <button id="backToPreview">← View papers</button>
          <button id="viewResults">View results</button>
        </div>
      </main>
    </>
  );
}
