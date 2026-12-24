export default function EditView() {
  return (
    <>
      <dialog id="edit">
        <div className="bar">
          <h2>Inspect &amp; crop</h2>
          <button id="close">Close ×</button>
        </div>
        <div className="editor">
          <div className="viewport">
            <div id="paper">
              <img id="source" alt="Source page" />
              <canvas id="overlay"></canvas>
            </div>
          </div>
          <aside>
            <div className="fields">
              <label>
                Source
                <select id="role">
                  <option value="q">Question</option>
                  <option value="k">Key</option>
                  <option value="s">Student</option>
                </select>
              </label>
              <label>
                Page<select id="page"></select>
              </label>
            </div>
            <div className="group">
              <button id="prev">←</button>
              <button id="next">→</button>
              <button id="minus">−</button>
              <button id="plus">+</button>
              <button id="fit">Fit</button>
            </div>
            <label>
              Assign to<select id="assign"></select>
            </label>
            <p id="hint"></p>
            <div id="evidence"></div>
            <div className="group">
              <button id="full">Whole page</button>
              <button id="original">Original</button>
            </div>
            <div className="group">
              <button id="apply" className="primary">
                Save crop
              </button>
              <button id="copy">Save copy</button>
            </div>
            <div className="group">
              <button id="delete">Remove crop</button>
              <button id="undo">Reset box</button>
            </div>
            <label className="inline">
              <input id="showall" type="checkbox" defaultChecked /> Show other
              crops
            </label>
            <div id="fragments"></div>
          </aside>
        </div>
      </dialog>
    </>
  );
}
