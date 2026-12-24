export default function LoginView() {
  return (
    <>
      <section id="login" hidden>
        <div className="intro">
          <div className="logo">
            <i></i>Paperbench
          </div>
          <div className="hero">
            <svg
              className="art"
              viewBox="0 0 440 265"
              fill="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="sheet" x1="0" x2="1" y1="0" y2="1">
                  <stop stopColor="#397dff" />
                  <stop offset="1" stopColor="#12359b" />
                </linearGradient>
              </defs>
              <g stroke="#497dff" strokeWidth="1.5" strokeLinejoin="round">
                <path d="M47 165l184-90 161 78-185 92z" fill="#0b1c4c" />
                <path d="M47 143l184-90 161 78-185 92z" fill="#102b71" />
                <path
                  d="M47 121l184-90 161 78-185 92z"
                  fill="url(#sheet)"
                  stroke="#8bb9ff"
                />
              </g>
              <g transform="matrix(.88 .43 -.88 .43 230 49)" fill="#e2efff">
                <rect width="66" height="9" rx="4" />
                <rect y="27" width="138" height="5" rx="2" />
                <rect y="44" width="120" height="5" rx="2" />
                <rect y="61" width="130" height="5" rx="2" />
                <rect y="97" width="18" height="18" rx="2" />
                <rect y="104" x="30" width="89" height="5" />
                <rect y="132" width="18" height="18" rx="2" />
                <rect y="139" x="30" width="116" height="5" />
              </g>
              <circle
                cx="330"
                cy="80"
                r="39"
                fill="#0b1e4d"
                stroke="#80baff"
                strokeWidth="2"
              />
              <path
                d="M313 79l12 12 22-24"
                stroke="#9ad1ff"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <h1>
              Every answer,
              <br />
              <span>side by side.</span>
            </h1>
            <p>
              Compare handwritten answers with the key, review suggested marks
              and export your results.
            </p>
          </div>
          <small>Local workspace &nbsp; / &nbsp; Teacher edition</small>
        </div>
        <div className="signin">
          <form id="loginForm">
            <div className="eyebrow">Account access</div>
            <h1>Sign in</h1>
            <p>Enter your credentials to open Paperbench.</p>
            <label>
              Username
              <input
                id="username"
                autoComplete="username"
                placeholder="Username"
                required
              />
            </label>
            <label>
              Password
              <div className="secret">
                <input
                  id="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="Enter password"
                />
                <button id="show" type="button">
                  Show
                </button>
              </div>
            </label>
            <p id="loginError" role="alert"></p>
            <button className="primary">Sign in &nbsp; &rarr;</button>
            <a className="accountLink" href="/register/">
              Register as a teacher
            </a>
            <small>PDFs and marks stay on this computer.</small>
          </form>
        </div>
      </section>
      <header hidden id="nav">
        <button id="brand" className="logo">
          <i></i>Paperbench
        </button>
        <div className="grow"></div>
        <span id="saved"></span>
        <button id="back" hidden>
          All papers
        </button>
        <button id="logout">Sign out</button>
      </header>
    </>
  );
}
