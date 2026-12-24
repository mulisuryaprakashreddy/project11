export default function AdviceView() {
  return (
    <>
      <dialog id="advice" aria-labelledby="adviceTitle">
        <div className="bar">
          <h2 id="adviceTitle">Local marking suggestion</h2>
          <button id="adviceClose">Close ×</button>
        </div>
        <div id="comparison"></div>
        <p id="concerns" className="notice" hidden></p>
        <div className="adviceFields">
          <label>
            Marking approach
            <select id="subject">
              <option value="general">General</option>
              <option value="choice">Multiple choice / true or false</option>
              <option value="math">Mathematics</option>
              <option value="science">Science</option>
              <option value="language">Language and writing</option>
            </select>
          </label>
          <label>
            Marking criteria (optional)
            <textarea
              id="criteria"
              rows="2"
              maxLength="600"
              placeholder="For example, allow one mark for the method."
            ></textarea>
          </label>
        </div>
        <label>
          Teacher-verified transcription (optional)
          <textarea
            id="verified"
            rows="2"
            maxLength="1200"
            placeholder="Leave blank for AI reading, or type exactly what the student wrote to skip that step."
          ></textarea>
        </label>
        <div className="bar">
          <button className="primary" id="ask">
            Get local suggestion
          </button>
          <small>Qwen3-VL 4B · Local CPU</small>
        </div>
        <div id="opinion" role="status"></div>
        <p className="muted">
          Check all three crops and the AI reading. Only the teacher awards
          marks. The CSV lists suggestions separately from awarded marks.
        </p>
      </dialog>
    </>
  );
}
