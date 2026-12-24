export default function WorkView() {
  return (
    <>
      <main id="work" hidden>
        <div className="bar">
          <div>
            <div className="eyebrow" id="mode"></div>
            <h1 id="name"></h1>
          </div>
          <div className="group">
            <button id="pages">Inspect pages</button>
            <button id="new">+ Row</button>
            <button id="images">Download crops</button>
            <button id="export" className="primary">
              Download CSV
            </button>
          </div>
        </div>
        <div className="bar toolbar">
          <div className="group">
            <button className="selected" id="all">
              All rows
            </button>
            <button id="review">Needs review</button>
            <button id="loose"></button>
          </div>
          <strong id="total"></strong>
        </div>
        <p id="countSummary" className="muted" hidden></p>
        <div className="bar queue">
          <div id="queueText" role="status"></div>
          <div className="group">
            <button id="pause">Pause queue</button>
            <button id="retry" hidden>
              Retry failed
            </button>
          </div>
        </div>
        <div id="warnings"></div>
        <div id="pool"></div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Question</th>
                <th>Question paper</th>
                <th>Official key</th>
                <th id="studentHead">Student work</th>
                <th id="markHead">Marks &amp; remarks</th>
              </tr>
            </thead>
            <tbody id="rows"></tbody>
          </table>
        </div>
        <p id="guide" className="muted" hidden>
          Edits to the key and question rows apply to new student evaluations.
        </p>
        <p id="scoreHelp" className="muted">
          Check the original pages before finishing. Select an AI badge to
          inspect its reasoning and Use mark to accept it. Unmatched work is
          never scored automatically. The subtotal includes all rows with marks.
          Handle optional questions manually.
        </p>
        <div className="bar bottomNav">
          <button id="returnToRoster">Back to students</button>
          <button id="proceed" className="primary">
            Proceed &rarr;
          </button>
        </div>
      </main>
    </>
  );
}
