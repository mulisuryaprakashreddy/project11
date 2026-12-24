export default function StudentReportView() {
  return (
    <>
      <dialog id="studentReport" aria-labelledby="reportTitle">
        <div className="bar reportHeader">
          <div>
            <div className="eyebrow">
              Student report &nbsp; / &nbsp; Read only
            </div>
            <h2 id="reportTitle"></h2>
            <small id="reportClass"></small>
          </div>
          <div className="group">
            <strong id="reportScore"></strong>
            <a id="reportDownload">Download CSV</a>
            <button id="reportClose">Close ×</button>
          </div>
        </div>
        <div className="documents" id="reportPapers"></div>
        <div className="bar">
          <h2 className="reportSection">Marks and remarks</h2>
          <small id="aiCoverage"></small>
        </div>
        <div className="listFrame">
          <table>
            <thead>
              <tr>
                <th>Question</th>
                <th>Awarded</th>
                <th>AI suggested</th>
                <th>Maximum</th>
                <th>Teacher remarks</th>
              </tr>
            </thead>
            <tbody id="reportRows"></tbody>
          </table>
        </div>
      </dialog>
    </>
  );
}
