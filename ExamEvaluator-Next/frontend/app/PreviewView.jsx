export default function PreviewView() {
  return (
    <>
      <main id="preview" className="wide" hidden>
        <div className="eyebrow">03 &nbsp; / &nbsp; Paper preview</div>
        <div className="bar">
          <div>
            <h1 id="previewName"></h1>
            <p id="previewClass"></p>
          </div>
          <button id="editPair">Edit question rows</button>
        </div>
        <div id="paperPair" className="documents"></div>
        <div className="bar bottomNav">
          <small id="examHint"></small>
          <button className="primary" id="nextPage">
            Next page &nbsp; →
          </button>
        </div>
      </main>
    </>
  );
}
