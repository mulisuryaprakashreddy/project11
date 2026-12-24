export default function SetupView() {
  return (
    <>
      <main id="setup" hidden>
        <div className="eyebrow">01 &nbsp; / &nbsp; Class details</div>
        <h1>Which class are you marking?</h1>
        <p>These details will appear in your marks CSV.</p>
        <form id="classForm" className="panel">
          <label>
            School or college name
            <input
              id="institution"
              maxLength="120"
              placeholder="Institution name"
              required
            />
          </label>
          <div className="fields">
            <label>
              Class
              <input
                id="className"
                placeholder="e.g. 10"
                maxLength="40"
                required
              />
            </label>
            <label>
              Section
              <input
                id="section"
                maxLength="40"
                placeholder="e.g. A"
                required
              />
            </label>
          </div>
          <div className="bar">
            <small>Next &nbsp; / &nbsp; Upload papers</small>
            <button className="primary">Continue &nbsp; &rarr;</button>
          </div>
        </form>
      </main>
    </>
  );
}
