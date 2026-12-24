export default function MetadataView() {
  return (
    <>
      <dialog id="metadata">
        <h2>Question details</h2>
        <form id="rowform">
          <label>
            Question label
            <input id="label" required maxLength="64" placeholder="A/2/a" />
          </label>
          <label>
            Maximum marks
            <input id="cap" type="number" min="0" step=".01" max="100000" />
          </label>
          <label>
            Teacher note
            <textarea id="comment" rows="3" maxLength="3000"></textarea>
          </label>
          <div className="bar">
            <button type="button" id="drop">
              Remove row
            </button>
            <button type="button" id="cancel">
              Cancel
            </button>
            <button className="primary">Save</button>
          </div>
        </form>
      </dialog>
      <div id="message" hidden role="alert"></div>
    </>
  );
}
