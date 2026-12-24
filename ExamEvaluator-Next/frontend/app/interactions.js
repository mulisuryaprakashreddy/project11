"use strict";
const $ = (s) => document.getElementById(s),
  roles = { q: "Question", k: "Key", s: "Student" };
let view,
  d,
  job,
  filter = "all",
  pending = Promise.resolve(),
  unsaved = false,
  session = 0;
const uid = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const make = (tag, text = "", cls = "") => {
  const a = document.createElement(tag);
  a.textContent = text;
  a.className = cls;
  return a;
};
const btn = (text, action, cls = "") => {
  const a = make("button", text, cls);
  a.type = "button";
  a.onclick = action;
  return a;
};
function error(e) {
  const msg = e.message || String(e);
  if (document.querySelector("dialog[open]")) {
    alert(msg);
    return;
  }
  $("message").textContent = msg;
  $("message").hidden = false;
  clearTimeout(error.timer);
  error.timer = setTimeout(() => ($("message").hidden = true), 8000);
}
async function api(url, method = "GET", body) {
  const headers = { "X-Exam": "local" };
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const res = await fetch("/api/jobs" + url, { method, headers, body });
  let json;
  try {
    json = await res.json();
  } catch {
    throw Error("Local server error. Check the launch window.");
  }
  if (res.status === 401) {
    location.reload();
    throw Error("Please sign in again.");
  }
  if (!res.ok)
    throw Object.assign(Error(json.detail || "Could not complete operation"), {
      status: res.status,
    });
  return json;
}
function persist(structural = false) {
  const payload = structuredClone({ regions: d.regions, rows: d.rows }),
    id = job;
  $("saved").textContent = "Saving…";
  unsaved = true;
  pending = pending
    .then(async () => {
      if (id !== job) return;
      const saved = await api("/" + id, "PUT", {
        ...payload,
        revision: d.revision,
      });
      if (id !== job) return;
      d.revision = saved.state.revision;
      if (pending === thisSave) {
        if (structural) d = saved.state;
        view = saved;
        if (currentView === "work") {
          if (structural) {
            syncTasks();
            render();
          } else subtotal();
        }
      }
      if (pending === thisSave) {
        unsaved = false;
        $("saved").textContent = "Saved locally";
      }
    })
    .catch((e) => {
      unsaved = true;
      $("saved").textContent = "Not saved";
      error(e);
    });
  const thisSave = pending;
  return pending;
}
window.onbeforeunload = (e) => {
  if (unsaved) {
    e.preventDefault();
    e.returnValue = "";
  }
};
function cropUrl(g, full = false) {
  return (
    "/api/jobs/" +
    job +
    "/crop/" +
    g.role +
    "/" +
    g.page +
    "?rect=" +
    g.rect.join(",") +
    "&full=" +
    full +
    (g.edges ? "&rid=" + g.id : "")
  );
}

function change() {
  persist(true);
}
function tile(g, count) {
  const box = make("div", "", "tile"),
    img = make("img");
  img.alt = roles[g.role] + " · page " + g.page;
  img.loading = "lazy";
  img.src = cropUrl(g);
  img.onclick = () => editor(g);
  img.title = "Click to adjust the crop";
  const controls = make("div", "", "group");
  controls.append(
    btn("Edit · p" + g.page, () => editor(g)),
    btn("Zoom", () => window.open(cropUrl(g, true), "_blank", "noopener")),
  );
  if (count > 1)
    controls.append(
      btn("↑", () => {
        const i = d.regions.indexOf(g),
          prior = d.regions
            .slice(0, i)
            .findLastIndex((a) => a.role === g.role && a.row === g.row);
        if (prior >= 0) {
          d.regions.splice(i, 1);
          d.regions.splice(prior, 0, g);
          change();
        }
      }),
    );
  if (g.instruction) box.append(make("small", g.instruction));
  box.append(img, controls);
  if (!g.checked && g.review.length)
    box.append(make("div", g.review.join(" · "), "notice"));
  return box;
}
function subtotal() {
  const { earned, maximum, marked, count } = view.totals;
  $("total").textContent = !d.pages.s.length
    ? count +
      " questions · " +
      view.keys +
      " with keys · " +
      (maximum === null ? "Check maxima" : maximum + " marks")
    : (marked === count ? "Total " : "Subtotal ") +
      earned.toFixed(2) +
      " / " +
      (maximum === null ? "?" : maximum.toFixed(2)) +
      " · " +
      marked +
      " of " +
      count +
      " marked";
}
function render() {
  const pair = !d.pages.s.length,
    columns = pair ? ["q", "k"] : ["q", "k", "s"];
  for (const el of ["studentHead", "markHead", "export", "scoreHelp"])
    $(el).hidden = pair;
  document.querySelector("#work .queue").hidden = pair;
  $("returnToRoster").textContent = pair
    ? "Back to preview"
    : "Back to students";
  $("role").querySelector("option[value=s]").disabled = pair;
  $("guide").hidden = !pair;
  const check = d.count_check,
    summary = $("countSummary");
  summary.hidden = !check;
  if (check) {
    const short = (xs) =>
      xs.slice(0, 10).join(", ") + (xs.length > 10 ? " ..." : "");
    const messages = ["Entered total " + check.total + "."];
    if (!check.active) messages.push(check.note);
    else {
      if (check.missing.length)
        messages.push(
          "Check these missing question numbers — " +
            short(check.missing) +
            ". Check the count and question labels.",
        );
      if (check.outside.length)
        messages.push(
          "Numbers outside the range — " +
            short(check.outside) +
            ". Check these rows manually.",
        );
      if (!check.missing.length && !check.outside.length)
        messages.push(
          "Matched the expected range of 1 to " + check.total + " at upload.",
        );
    }
    const changes = d.regions.filter(
      (g) =>
        g.role === "s" &&
        !g.checked &&
        g.review.some((v) =>
          /^Verify (number change|range-based suggestion)/.test(v),
        ),
    );
    if (changes.length)
      messages.push(
        "Check " +
          changes.length +
          " suggested number " +
          (changes.length === 1 ? "change" : "changes") +
          " in Needs review.",
      );
    summary.textContent = messages.join(" ");
  }
  $("work").classList.toggle("pair", pair);
  const pool = d.regions.filter((g) => !g.row);
  $("loose").textContent = "Unassigned (" + pool.length + ")";
  for (const key of ["all", "loose", "review"])
    $(key).classList.toggle("selected", filter === key);
  $("rows").replaceChildren();
  $("pool").replaceChildren();
  $("warnings").replaceChildren();
  const notes = [];
  if (pool.length)
    notes.push(
      pool.length +
        " unassigned crop(s). Open Unassigned to link extra work or remove headers.",
    );
  if (!d.rows.length)
    notes.push("No question rows found. Add a row, then draw or assign crops.");
  for (const [role, pages] of Object.entries(d.pages))
    for (const p of pages)
      for (const reason of p.notes)
        notes.push(roles[role] + " p" + p.page + " · " + reason);
  if (notes.length)
    $("warnings").textContent =
      notes.slice(0, 5).join("   /   ") +
      (notes.length > 5 ? " … Inspect pages for more." : "");
  if (filter === "loose")
    for (const g of pool) {
      const card = make("div", "", "fragment");
      card.append(
        make("strong", roles[g.role] + " · " + (g.label || "No label")),
        tile(g, 1),
        btn("Assign or adjust", () => editor(g)),
      );
      $("pool").append(card);
    }
  document.querySelector(".scroll").hidden = filter === "loose";
  let needs = 0;
  for (const r of d.rows) {
    const gs = d.regions.filter((g) => g.row === r.id);
    const problem = view.review.includes(r.id);
    if (problem) needs++;
    if (filter === "loose" || (filter === "review" && !problem)) continue;
    const tr = make("tr"),
      first = make("td");
    first.append(
      btn(r.label, () => rowEditor(r)),
      make("p", "Edit row", "muted"),
    );
    if (problem) first.append(make("div", "Check", "notice"));
    if (pair && r.comment) first.append(make("small", r.comment));
    tr.append(first);
    for (const role of columns) {
      const td = make("td"),
        pieces = gs.filter((g) => g.role === role);
      for (const g of pieces) td.append(tile(g, pieces.length));
      if (!pieces.length) td.append(make("p", "No match yet", "muted"));
      td.append(
        btn(
          "+ Crop",
          () => editor(null, role, r.id, pieces.at(-1)?.page || 1),
          "mini",
        ),
      );
      tr.append(td);
    }
    if (pair) {
      first.append(make("small", "Max " + (r.maximum ?? "—")));
      $("rows").append(tr);
      continue;
    }
    const mark = make("td"),
      input = make("input");
    input.type = "number";
    input.step = ".01";
    input.min = "0";
    input.max = r.maximum ?? 100000;
    input.value = r.score ?? "";
    input.placeholder = "—";
    input.setAttribute("aria-label", "Marks for " + r.label);
    input.onkeydown = (e) => {
      if (e.key === "Enter") input.blur();
    };
    input.onchange = () => {
      if (!input.checkValidity()) {
        error("Use a valid score within the maximum.");
        input.value = r.score ?? "";
        return;
      }
      r.score = input.value === "" ? null : Number(input.value);
      r.recheck = false;
      subtotal();
      persist();
      mark.querySelector(".notice")?.remove();
    };
    mark.append(input, make("small", "Out of " + (r.maximum ?? "—")));
    const note = make("textarea");
    note.rows = 2;
    note.maxLength = 3000;
    note.placeholder = "Reason for deduction or feedback";
    note.setAttribute("aria-label", "Remarks for " + r.label);
    note.value = r.comment || "";
    note.onchange = () => {
      r.comment = note.value;
      persist();
    };
    const caption = make("label", "Remarks");
    caption.append(note);
    mark.append(caption);
    if (r.recheck) {
      const b = btn(
        "Recheck mark",
        () => {
          r.recheck = false;
          change();
        },
        "notice",
      );
      mark.append(b);
    }
    if (view.tasks.some((t) => t.rid === r.id && t.state !== "missing"))
      mark.append(btn("AI details", () => advice(r, gs), "aiBtn"));
    mark.className = "grade";
    const badge = make("div", "", "result");
    badge.id = "result-" + r.id;
    mark.append(badge);
    tr.append(mark);
    $("rows").append(tr);
  }
  paintTasks();
  $("review").textContent = "Needs review (" + needs + ")";
  subtotal();
}
for (const key of ["all", "loose", "review"])
  $(key).onclick = () => {
    filter = key;
    render();
  };
$("images").onclick = async () => {
  await pending;
  if (!unsaved) location.href = "/api/jobs/" + job + "/screenshots.zip";
};
$("export").onclick = async () => {
  await pending;
  if (!unsaved) location.href = "/api/jobs/" + job + "/marks.csv";
};
$("pages").onclick = () => editor(null, d.pages.s.length ? "s" : "q", null, 1);
$("new").onclick = () => rowEditor(null);
$("cancel").onclick = () => $("metadata").close();
function rowEditor(row) {
  $("label").value = row?.label ?? "";
  $("cap").value = row?.maximum ?? "";
  $("comment").value = row?.comment ?? "";
  $("drop").hidden = !row;
  $("drop").onclick = () => {
    if (
      !confirm(
        "Remove the row and its mark? The screenshots will become unassigned.",
      )
    )
      return;
    for (const g of d.regions) if (g.row === row.id) g.row = null;
    d.rows = d.rows.filter((r) => r !== row);
    $("metadata").close();
    change();
  };
  $("rowform").onsubmit = (e) => {
    e.preventDefault();
    const label = $("label").value.trim(),
      maximum = $("cap").value === "" ? null : Number($("cap").value);
    if (!label || d.rows.some((r) => r !== row && r.label === label)) {
      error("Choose a unique question label.");
      return;
    }
    if (row && maximum !== null && row.score > maximum) {
      error("Clear or revise the existing mark first.");
      return;
    }
    const r = row || { id: uid(), score: null, recheck: false };

    Object.assign(r, { label, maximum, comment: $("comment").value });
    if (!row) d.rows.push(r);
    $("metadata").close();
    filter = "all";
    change();
  };
  $("metadata").showModal();
}
let current, rect, zoom, drag, before;
const canvas = $("overlay"),
  ctx = canvas.getContext("2d");
function visibleRegions() {
  return d.regions.filter(
    (g) => g.role === $("role").value && g.page === Number($("page").value),
  );
}
function draw() {
  const w = canvas.width,
    h = canvas.height,
    scale = w / (canvas.clientWidth || 700);
  ctx.clearRect(0, 0, w, h);
  function paint(r, active, text) {
    const [a, b, c, f] = r,
      x = a * w,
      y = b * h;
    ctx.lineWidth = 2 * scale;
    ctx.strokeStyle = active ? "#00775b" : "#c68110";
    ctx.fillStyle = active ? "#00835c16" : "#d6982412";
    ctx.fillRect(x, y, (c - a) * w, (f - b) * h);
    ctx.strokeRect(x, y, (c - a) * w, (f - b) * h);
    ctx.fillStyle = ctx.strokeStyle;
    if (active)
      for (const i of [a, c])
        for (const j of [b, f])
          ctx.fillRect(
            i * w - 5 * scale,
            j * h - 5 * scale,
            10 * scale,
            10 * scale,
          );
    if (text) {
      ctx.font = "bold " + Math.round(scale * 13) + "px sans-serif";
      ctx.fillText(text, x + 2 * scale, Math.max(14 * scale, y - 4 * scale));
    }
  }
  if ($("showall").checked)
    for (const g of visibleRegions())
      if (g !== current)
        paint(g.rect, false, d.rows.find((r) => r.id === g.row)?.label || "?");
  if (rect) paint(rect, true, "");
  if (current?.edges && rect && String(rect) === String(current.rect)) {
    ctx.strokeStyle = "#ad3e0c";
    ctx.lineWidth = 2 * scale;
    for (const pts of Object.values(current.edges)) {
      ctx.beginPath();
      for (const [x, y] of pts) ctx.lineTo(x * w, y * h);
      ctx.stroke();
    }
  }
}
function syncPage() {
  const role = $("role").value,
    n = Number($("page").value),
    page = d.pages[role][n - 1];
  $("prev").disabled = n <= 1;
  $("next").disabled = n >= d.pages[role].length;
  $("source").onload = () => {
    canvas.width = $("source").naturalWidth;
    canvas.height = $("source").naturalHeight;
    draw();
  };
  $("source").src = "/api/jobs/" + job + "/page/" + role + "/" + n;
  $("copy").hidden = $("delete").hidden = !current;
  $("hint").textContent =
    "Drag a new box or move a green corner. Drag inside to move. Save copy to share a diagram or split a crop.";
  if (current?.edges)
    $("hint").textContent =
      "Orange line shows the automatic cut. Resize or redraw the box to switch to a rectangle. Check the whole answer before saving.";
  $("evidence").textContent = [
    ...page.notes,
    ...(current?.review || []),
    current?.read ? "Read as " + current.read : "",
  ]
    .filter(Boolean)
    .join(" · ");
  $("fragments").replaceChildren(
    make("small", "Select an existing crop on this page"),
    make("br"),
  );
  for (const g of visibleRegions())
    $("fragments").append(
      btn(d.rows.find((r) => r.id === g.row)?.label || "Unassigned", () =>
        editor(g),
      ),
    );
  draw();
}
function editor(g, role = "s", row = null, page = 1) {
  current = g;
  rect = g ? [...g.rect] : null;
  drag = null;
  $("role").value = g?.role ?? role;
  $("page").replaceChildren();
  for (const p of d.pages[$("role").value])
    $("page").add(new Option("Page " + p.page, p.page));
  $("page").value = g?.page ?? page;
  $("assign").replaceChildren(new Option("Unassigned", ""));
  for (const r of d.rows) $("assign").add(new Option(r.label, r.id));
  $("assign").value = g?.row ?? row ?? "";
  if (!$("edit").open) {
    $("edit").showModal();
    setZoom(100);
  }
  syncPage();
}
function setZoom(z) {
  zoom = Math.min(350, Math.max(40, z));
  $("paper").style.width = zoom + "%";
  draw();
}
$("fit").onclick = () => setZoom(100);
$("minus").onclick = () => setZoom(zoom - 25);
$("plus").onclick = () => setZoom(zoom + 25);
$("role").onchange = () => editor(null, $("role").value, $("assign").value, 1);
$("page").onchange = () =>
  editor(null, $("role").value, $("assign").value, +$("page").value);
$("next").onclick = () => {
  $("page").selectedIndex++;
  $("page").onchange();
};
$("prev").onclick = () => {
  $("page").selectedIndex--;
  $("page").onchange();
};
$("showall").onchange = draw;
$("close").onclick = () => $("edit").close();
$("undo").onclick = () => {
  rect = current ? [...current.rect] : null;
  draw();
};
$("full").onclick = () => {
  rect = [0, 0, 1, 1];
  draw();
};
$("original").onclick = () =>
  window.open($("source").src + "?original=true", "_blank", "noopener");
function point(e) {
  const a = canvas.getBoundingClientRect();
  return [
    Math.max(0, Math.min(1, (e.clientX - a.left) / a.width)),
    Math.max(0, Math.min(1, (e.clientY - a.top) / a.height)),
  ];
}
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = point(e);
  before = rect && [...rect];
  drag = { x, y };
  if (rect) {
    const [a, b, c, f] = rect;
    for (const u of [a, c])
      for (const v of [b, f])
        if (
          Math.abs(x - u) * canvas.clientWidth < 14 &&
          Math.abs(y - v) * canvas.clientHeight < 14
        ) {
          drag = { x: u === a ? c : a, y: v === b ? f : b };
          return;
        }
    if (x > a && x < c && y > b && y < f && !e.shiftKey) drag.move = true;
  }
};
canvas.onpointermove = (e) => {
  if (!drag) return;
  const [x, y] = point(e);
  if (drag.move) {
    const [a, b, c, f] = before,
      dx = Math.max(-a, Math.min(1 - c, x - drag.x)),
      dy = Math.max(-b, Math.min(1 - f, y - drag.y));
    rect = [a + dx, b + dy, c + dx, f + dy];
  } else
    rect = [
      Math.min(drag.x, x),
      Math.min(drag.y, y),
      Math.max(drag.x, x),
      Math.max(drag.y, y),
    ];
  draw();
};
canvas.onpointerup = canvas.onpointercancel = () => {
  drag = null;
};
function apply(copy) {
  if (!rect || rect[2] - rect[0] <= 0.001 || rect[3] - rect[1] <= 0.001) {
    error("Draw a box on the page first.");
    return;
  }
  const row = $("assign").value || null;

  const entry =
    current && !copy ? current : { id: uid(), review: [], read: "" };
  if (
    entry.edges &&
    (String(entry.rect) !== String(rect) ||
      entry.role !== $("role").value ||
      entry.page !== +$("page").value)
  )
    delete entry.edges;
  Object.assign(entry, {
    role: $("role").value,
    page: +$("page").value,
    row,
    rect: [...rect],
    checked: true,
  });
  if (!current || copy) d.regions.push(entry);
  $("edit").close();
  if (row) filter = "all";
  change();
}
$("apply").onclick = () => apply(false);
$("copy").onclick = () => apply(true);
$("delete").onclick = () => {
  if (
    !current ||
    !confirm("Remove this crop? The full PDF page will remain available.")
  )
    return;
  d.regions = d.regions.filter((g) => g !== current);
  $("edit").close();
  change();
};

let selectedRow = null,
  asking = false;
function advice(row, gs) {
  selectedRow = row;
  $("adviceTitle").textContent =
    "Question " +
    row.label +
    " · " +
    row.maximum +
    (row.maximum === 1 ? " mark available" : " marks available");
  $("comparison").replaceChildren();
  for (const kind of ["q", "k", "s"]) {
    const block = make("div");
    block.append(make("strong", roles[kind]));
    for (const g of gs.filter((g) => g.role === kind)) {
      const img = make("img");
      img.src = cropUrl(g);
      img.alt = roles[kind] + " page " + g.page;
      if (g.instruction) block.append(make("p", g.instruction));
      block.append(img);
    }
    $("comparison").append(block);
  }
  const flags = gs.filter((g) => !g.checked).flatMap((g) => g.review);
  $("concerns").hidden = !flags.length;
  $("concerns").textContent =
    "Check before requesting a mark · " + [...new Set(flags)].join(" · ");
  $("verified").value = "";
  $("criteria").value = "";
  $("opinion").replaceChildren();
  if (asking)
    $("opinion").textContent = "Finishing a previous request. Please wait.";
  const task = tasks.find((t) => t.id === job && t.rid === row.id);
  if (task?.result) showResult(task.result);
  $("advice").showModal();
}
$("adviceClose").onclick = () => $("advice").close();
$("advice").onclose = () => {
  selectedRow = null;
  rowRequest = null;
};
$("ask").onclick = async () => {
  if (asking || !selectedRow) return;
  if (activeTask) {
    $("opinion").textContent =
      "Pause the queue and wait for the current row to finish.";
    return;
  }
  const row = selectedRow,
    epoch = session,
    subject = $("subject").value,
    note = $("criteria").value,
    verified = $("verified").value.trim();
  const output = $("opinion");
  const stamp = Symbol();
  rowRequest = stamp;
  asking = true;
  for (const k of ["ask", "subject", "criteria", "verified"])
    $(k).disabled = true;
  output.textContent =
    "Reading the handwriting, then checking the key locally. This may take several minutes. Closing this window lets the current task finish in the background.";
  try {
    await pending;
    if (unsaved || epoch !== session)
      throw Error("Save the evaluation before requesting advice.");
    const response = await api("/" + job + "/suggest/" + row.id, "POST", {
      revision: d.revision,
      subject,
      note,
      verified,
    });
    const task = tasks.find((t) => t.id === job && t.rid === row.id);
    if (task && epoch === session) {
      task.result = response;
      task.state = "done";
      paintTasks();
    }
    if (rowRequest !== stamp || row !== selectedRow || epoch !== session)
      return;
    output.replaceChildren(
      make(
        "strong",
        response.score === null
          ? "Teacher review needed"
          : "Suggested mark  " + response.score + " / " + row.maximum,
      ),
    );
    for (const [title, value] of [
      [
        verified ? "Teacher transcription" : "AI reading of handwriting",
        response.reading,
      ],
      ["Key requirement", response.expected],
      ["Reason", response.reason],
    ]) {
      if (value) output.append(make("small", title), make("div", value));
    }
    if (!verified && response.reading && response.reading.length <= 1200)
      output.append(
        btn("Edit this reading", () => {
          $("verified").value = response.reading;
          $("verified").focus();
          output.textContent = "Correct the text and request a new suggestion.";
        }),
      );
  } catch (e) {
    if (selectedRow === row && rowRequest === stamp)
      output.textContent = e.message;
  } finally {
    if (selectedRow && rowRequest !== stamp)
      output.textContent = "Ready for a new request.";
    asking = false;
    for (const k of ["ask", "subject", "criteria", "verified"])
      $(k).disabled = false;
  }
};
let rowRequest = null;
for (const k of ["subject", "criteria", "verified"])
  $(k).oninput = () => $("opinion").replaceChildren();

("use strict");
let examId = null,
  examTitle = "",
  examInfo = {},
  studentInfo = {},
  currentView = "";
const screens = ["home", "preview", "roster", "work", "results"];
function screen(view, hash = "") {
  currentView = view;
  for (const key of screens) $(key).hidden = key !== view;
  $("back").hidden = view === "home";
  $("saved").textContent =
    view === "work" ? "Saved locally" : "Teacher workspace";
  history.replaceState(null, "", location.pathname + (hash ? "#" + hash : ""));
  window.scrollTo(0, 0);
}
function classLabel(info) {
  return [
    info?.institution,
    info?.className && "Class " + info.className,
    info?.section && "Section " + info.section,
  ]
    .filter(Boolean)
    .join(" · ");
}
function studentLabel(info) {
  return [info?.student, info?.roll && "Roll no. " + info.roll]
    .filter(Boolean)
    .join(" · ");
}
async function home() {
  if (
    job &&
    tasks.some((t) => ["running", "queued"].includes(t.state)) &&
    !confirm(
      "Leave the evaluation? Saved suggestions stay available. Reopen it to resume.",
    )
  )
    return;
  await pending;
  if (unsaved && !confirm("Leave without saving the latest changes?")) return;
  unsaved = false;
  job = null;
  session++;
  resetQueue();
  examId = null;
  $("setup").hidden = true;
  screen("home");
  $("progress").hidden = true;
  $("submit").disabled = false;
  $("upload").reset();
  const epoch = session;
  try {
    const list = await api("");
    if (epoch !== session) return;
    $("history").replaceChildren();
    const roots = list;
    if (!roots.length)
      $("history").append(make("p", "Your exams will appear here."));
    for (const item of roots) {
      const div = make("div", "", "record");
      const title = make("div", "", "grow");
      title.append(
        make("strong", item.name),
        make("small", classLabel(item.classroom)),
      );
      div.append(title);
      const count = item.studentCount;
      if (item.status === "ready" && !item.has_student) {
        div.append(
          btn("View papers", () => openJob(item.id)),
          btn("Students (" + count + ")", () => showList(item.id, false)),
        );
      } else if (item.status !== "failed") {
        div.append(
          btn(item.has_student ? "Open evaluation" : "Open", () =>
            openJob(item.id),
          ),
        );
      } else div.append(make("small", "Upload failed"));
      if (item.status !== "running" && !count)
        div.append(btn("Delete", () => removeRecord(item.id, home)));
      $("history").append(div);
    }
  } catch (e) {
    error(e);
  }
}
async function removeRecord(id, refresh) {
  if (!confirm("Delete this record, its marks and its copies of the PDFs?"))
    return;
  try {
    await api("/" + id, "DELETE");
    await refresh();
  } catch (e) {
    error(e);
  }
}
$("back").onclick = $("brand").onclick = home;
for (const k of ["q", "k", "s"]) {
  const select = $("upload").elements[k + "cols"];
  for (const [v, t] of [
    ["auto", "Automatic"],
    ["one", "One column"],
    ["two", "Two equal columns"],
  ])
    select.add(new Option(t, v));
}
$("upload").onsubmit = async (e) => {
  e.preventDefault();
  $("submit").disabled = true;
  $("progress").hidden = false;
  $("progress").textContent = "Reading both papers…";
  const form = new FormData(e.target);
  for (const [k, v] of Object.entries(classroom)) form.set(k, v);

  try {
    const { id } = await api("", "POST", form);
    await openJob(id);
  } catch (e) {
    error(e);
  } finally {
    $("submit").disabled = false;
    $("progress").hidden = true;
  }
};
async function openJob(id, progress = $("progress")) {
  const epoch = ++session;
  resetQueue();
  progress.hidden = false;
  progress.textContent = "Opening papers…";
  try {
    while (epoch === session) {
      const p = await api("/" + id);
      if (epoch !== session) return;
      if (p.status === "ready") {
        view = p;
        job = id;
        d = p.state;
        filter = "all";
        if (!d.pages.s.length) {
          examId = id;
          examTitle = d.name;
          examInfo = p.classroom;
          showPreview();
        } else {
          examId = p.exam_id || null;
          studentInfo = p.classroom;
          screen("work", id);
          $("mode").textContent = [
            classLabel(studentInfo),
            studentInfo.roll && "Roll no. " + studentInfo.roll,
          ]
            .filter(Boolean)
            .join(" · ");
          $("name").textContent = d.name;
          $("subject").value = p.subject;
          beginQueue(p);
          render();
          $("proceed").hidden = false;
          $("returnToRoster").hidden = !examId;
        }
        return;
      }
      if (p.status === "failed") throw Error(p.error);
      progress.textContent = [
        p.stage,
        roles[p.role],
        p.page ? "Page " + p.page + " of " + p.total : "",
      ]
        .filter(Boolean)
        .join(" · ");
      await delay(700);
    }
  } catch (e) {
    if (!currentView) await home();
    error(e);
  } finally {
    progress.hidden = true;
  }
}
function documentPanel(id, role, pages) {
  const card = make("section", "", "document");
  const title = {
    q: "Question paper",
    k: "Answer key",
    s: "Handwritten answers",
  }[role];
  const bar = make("div", "", "docbar"),
    tools = make("div", "", "group");
  const viewer = make("div", "", "pageStack");
  viewer.tabIndex = 0;
  viewer.setAttribute("aria-label", title);
  let zoom = 100;
  const level = make("span", "100%");
  const scale = (step) => {
    zoom = Math.max(75, Math.min(250, zoom + step));
    level.textContent = zoom + "%";
    viewer.style.setProperty("--paper-width", zoom + "%");
  };
  const minus = btn("−", () => scale(-25)),
    plus = btn("+", () => scale(25));
  minus.setAttribute("aria-label", "Zoom out " + title);
  plus.setAttribute("aria-label", "Zoom in " + title);
  tools.append(minus, level, plus);
  const heading = make("div");
  heading.append(
    make("strong", title),
    make("small", pages.length + " page" + (pages.length === 1 ? "" : "s")),
  );
  bar.append(heading, tools);
  pages.forEach((_, index) => {
    const img = make("img");
    img.alt = title + " page " + (index + 1);
    img.loading = index ? "lazy" : "eager";
    img.src =
      "/api/jobs/" +
      id +
      "/page/" +
      role +
      "/" +
      (index + 1) +
      "?original=true";
    img.onerror = () => {
      img.alt =
        "Page " +
        (index + 1) +
        " could not be loaded. Reopen the paper to retry.";
    };
    viewer.append(img);
  });
  if (!pages.length) viewer.append(make("p", "No pages available."));
  card.append(bar, viewer);
  return card;
}
function showPreview() {
  screen("preview", examId);
  $("previewName").textContent = examTitle;
  $("previewClass").textContent = classLabel(examInfo);
  $("paperPair").replaceChildren(
    ...["q", "k"].map((k) => documentPanel(examId, k, d.pages[k])),
  );
  $("nextPage").disabled = !d.rows.length;
  $("examHint").textContent = d.rows.length
    ? d.rows.length + " marking rows detected. Scroll each paper independently."
    : "No rows detected. Open Edit question rows to add them.";
}
$("editPair").onclick = () => {
  screen("work", examId);
  $("name").textContent = examTitle;
  $("mode").textContent = "Exam setup";
  $("proceed").hidden = true;
  $("returnToRoster").hidden = false;
  $("returnToRoster").textContent = "Back to preview";
  filter = "all";
  render();
};
$("nextPage").onclick = () => showList(examId, false);
$("backToPreview").onclick = () => openJob(examId, $("rosterProgress"));
$("viewResults").onclick = () => showList(examId, true);
function totalText(t) {
  const value = t.marked ? t.earned : "—";
  return value + " / " + (t.maximum ?? "—");
}
function completion(t) {
  return t.completion;
}
async function showList(id, results, focusId = null) {
  if (!id) return;
  await pending;
  if (unsaved) {
    error("Save the latest edits before leaving.");
    return;
  }
  const epoch = ++session;
  try {
    const [exam, entries] = await Promise.all([
      api("/" + id),
      api("/" + id + "/students"),
    ]);
    if (epoch !== session) return;
    if (exam.status !== "ready")
      throw Error("The exam is still being prepared.");
    resetQueue();
    job = null;
    examId = id;
    examTitle = exam.state.name;
    examInfo = exam.classroom;
    // Standalone evaluations from older versions have no parent roster.
    const standalone = exam.state.pages.s.length > 0;
    if (standalone) {
      results = true;
      entries.push({
        id,
        status: "ready",
        totals: exam.totals,
        classroom: {
          ...examInfo,
          student: examInfo.student || examTitle,
          roll: examInfo.roll || "--",
        },
      });
    }
    $("manageStudents").textContent = standalone
      ? "Back to marking"
      : "Back to students";
    $("manageStudents").onclick = () =>
      standalone ? openJob(id) : showList(id, false);
    const key = results ? "results" : "roster";
    screen(key, key + "/" + id);
    $(key + "Info").textContent = [examTitle, classLabel(examInfo)]
      .filter(Boolean)
      .join(" · ");
    if (results) {
      $("exportClass").disabled = !entries.length;
      $("exportClass").onclick = () => {
        location.href = "/api/jobs/" + id + "/class.csv";
      };
    }
    const container = $(key + "Rows");
    container.replaceChildren();
    $(key + "Empty").hidden = entries.length > 0;
    for (const entry of entries) {
      const row = make("tr");
      const info = entry.classroom,
        ready = entry.status === "ready";
      const open = () =>
        results ? report(entry.id) : openJob(entry.id, $("rosterProgress"));
      const person = make("td");
      person.append(
        ready
          ? btn(info.student, open, "studentLink")
          : make("span", info.student),
      );
      row.append(
        make("td", info.roll),
        person,
        make("td", ready ? completion(entry.totals) : entry.status),
        make("td", ready ? totalText(entry.totals) : "—"),
      );
      if (results && ready) {
        row.onclick = (e) => {
          if (!e.target.closest("button")) open();
        };
        row.className =
          entry.id === focusId ? "clickable focusStudent" : "clickable";
      }
      if (!results) {
        const actions = make("td", "", "actions");
        if (ready) actions.append(btn("Mark paper", open));
        if (entry.status !== "running")
          actions.append(
            btn("Remove", () =>
              removeRecord(entry.id, () => showList(id, false)),
            ),
          );
        row.append(actions);
      }
      container.append(row);
    }
    if (results && focusId) {
      const entry = entries.find((i) => i.id === focusId);
      if (entry?.totals)
        $("resultsTitle").textContent =
          entry.classroom.student +
          "  ·  " +
          totalText(entry.totals) +
          (entry.totals.marked < entry.totals.count ? " so far" : "");
    } else $("resultsTitle").textContent = "Student results";
  } catch (e) {
    if (!currentView) await home();
    error(e);
  }
}
$("createStudent").onclick = () => {
  $("studentForm").reset();
  $("studentError").textContent = "";
  $("studentDialog").showModal();
};
$("cancelStudent").onclick = () => $("studentDialog").close();
$("studentForm").onsubmit = async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  form.set("reuse", examId);
  form.set("exam_id", examId);
  form.set("mode", "balanced");
  if (!form.get("student").trim() || !form.get("roll").trim()) {
    $("studentError").textContent = "Enter a name and roll number.";
    return;
  }
  $("evaluate").disabled = true;
  $("studentError").textContent = "";
  try {
    while (activeTask || asking) {
      $("studentError").textContent = "Finishing the previous AI request…";
      await delay(400);
      if (!$("studentDialog").open) return;
    }
    const { id } = await api("", "POST", form);
    $("studentDialog").close();
    $("createStudent").disabled = true;
    await openJob(id, $("rosterProgress"));
    if (currentView === "roster") await showList(examId, false);
  } catch (err) {
    $("studentError").textContent = err.message;
  } finally {
    $("evaluate").disabled = false;
    $("createStudent").disabled = false;
  }
};
$("returnToRoster").onclick = async () => {
  await pending;
  if (unsaved) {
    error("Save the latest edits before leaving.");
    return;
  }
  if (!d.pages.s.length) {
    showPreview();
    return;
  }
  await showList(examId, false);
};
$("proceed").onclick = async () => {
  $("proceed").disabled = true;
  try {
    await pending;
    if (unsaved) {
      error("Your marks have not saved. Retry before proceeding.");
      return;
    }
    await showList(examId || job, true, job);
  } finally {
    $("proceed").disabled = false;
  }
};
async function report(id) {
  try {
    const p = await api("/" + id);
    if (p.status !== "ready")
      throw Error("The student paper is still processing.");
    $("reportTitle").textContent = studentLabel(p.classroom) || p.state.name;
    $("reportClass").textContent = classLabel(p.classroom);
    $("reportScore").textContent =
      totalText(p.totals) + " · " + completion(p.totals);
    $("reportPapers").replaceChildren(
      ...["q", "k", "s"].map((role) =>
        documentPanel(id, role, p.state.pages[role]),
      ),
    );
    $("reportRows").replaceChildren();
    const available = p.available;
    for (const r of p.state.rows) {
      const tr = make("tr");
      const result = p.suggestions?.[r.id];
      const ai = make(
        "td",
        result ? String(result.score ?? "Teacher review") : "No suggestion",
        "aiMark",
      );

      if (result?.reason) ai.title = result.reason;
      tr.append(
        make("td", r.label),
        make("td", String(r.score ?? "Unmarked")),
        ai,
        make("td", String(r.maximum ?? "—")),
        make("td", r.comment || "—"),
      );
      $("reportRows").append(tr);
    }
    $("aiCoverage").textContent =
      "AI marks available for " +
      available +
      " of " +
      p.state.rows.length +
      " questions. Only awarded marks count toward the total.";
    $("reportDownload").href = "/api/jobs/" + id + "/marks.csv";
    $("studentReport").showModal();
    $("studentReport").scrollTop = 0;
  } catch (e) {
    error(e);
  }
}
$("reportClose").onclick = () => $("studentReport").close();
$("studentReport").onclose = () => $("reportPapers").replaceChildren();

("use strict");
let classroom = {},
  tasks = [],
  activeTask = null,
  paused = false,
  queueEpoch = 0,
  markingSubject = "general";
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function auth(path, body) {
  const res = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Exam": "local", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.detail);
  return result;
}
function classStep() {
  $("login").hidden = $("home").hidden = $("work").hidden = true;
  $("nav").hidden = $("setup").hidden = false;
  $("saved").textContent = "Teacher workspace";
  $("brand").disabled = true;
  $("institution").focus();
}
$("show").onclick = () => {
  const input = $("password");
  input.type = input.type === "text" ? "password" : "text";
  $("show").textContent = input.type === "text" ? "Hide" : "Show";
};
$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const signed = await auth("login", {
      username: $("username").value.trim(),
      password: $("password").value,
    });
    $("password").value = "";
    sessionStorage.removeItem("classroom");
    sessionStorage.setItem("owner", signed.id);
    if (signed.role === "ADMIN") {
      location.replace("/admin/");
      return;
    }
    classStep();
  } catch (err) {
    $("loginError").textContent = err.message;
  }
};
$("logout").onclick = async () => {
  await pending;
  if (unsaved && !confirm("Leave without saving your latest changes?")) return;
  resetQueue();
  await auth("logout", {});
  sessionStorage.removeItem("classroom");
  unsaved = false;
  history.replaceState(null, "", "/");
  location.reload();
};
$("editClass").onclick = classStep;
function setClass(info) {
  classroom = info;
  for (const [k, v] of Object.entries(info)) $(k).value = v;
  $("classDisplay").textContent =
    info.institution +
    " · Class " +
    info.className +
    " · Section " +
    info.section;
  $("brand").disabled = false;
  $("setup").hidden = true;
  $("nav").hidden = false;
}
$("classForm").onsubmit = (e) => {
  e.preventDefault();
  const info = {};
  for (const k of ["institution", "className", "section"]) {
    info[k] = $(k).value.trim();
    if (!info[k]) {
      $(k).focus();
      error("Complete your class details.");
      return;
    }
  }
  sessionStorage.setItem("classroom", JSON.stringify(info));
  setClass(info);
  home();
};
function resetQueue() {
  tasks = [];
  paused = false;
  queueEpoch++;
}
function syncTasks() {
  tasks = view.tasks.map((t) => {
    const running =
      activeTask?.id === job &&
      activeTask.rid === t.rid &&
      activeTask.signature === t.signature;
    return running
      ? activeTask
      : {
          ...t,
          id: job,
          name: d.name,
          subject: markingSubject,
          revision: d.revision,
        };
  });
  pump(queueEpoch);
}
function beginQueue(data) {
  markingSubject = data.subject || "general";
  syncTasks();
}
function showResult(r) {
  const el = $("opinion");
  el.replaceChildren(
    make(
      "strong",
      r.score === null
        ? "Teacher review needed"
        : "Suggested mark " + r.score + " / " + selectedRow.maximum,
    ),
  );
  for (const [key, value] of [
    ["Student reading", r.reading],
    ["Key requirement", r.expected],
    ["Reason", r.reason],
  ]) {
    if (value) el.append(make("small", key), make("div", value));
  }
}
function paintTasks() {
  const waiting = tasks.filter((t) => t.state === "queued").length;
  const done = tasks.filter((t) => t.state === "done").length;
  const failed = tasks.filter((t) => t.state === "failed").length;
  const missing = tasks.filter((t) => t.state === "missing").length;
  const live = tasks.includes(activeTask);
  $("queueText").textContent = [
    "AI suggestions",
    done + " of " + tasks.length + " processed",
    live ? "Reading " + activeTask.name + " / Q" + activeTask.label : "",
    paused ? "Paused" : "",
    failed ? failed + " failed" : "",
    missing ? missing + " need crops or marks" : "",
  ]
    .filter(Boolean)
    .join("  ·  ");
  $("retry").hidden = !failed;
  $("pause").hidden = !waiting && !live;
  $("pause").textContent = paused ? "Resume queue" : "Pause queue";
  for (const t of tasks) {
    if (t.id !== job) continue;
    const box = $("result-" + t.rid);
    if (!box) continue;
    box.replaceChildren();
    const label = {
      queued: "Queued",
      missing: "Check inputs",
      running: "Reading",
      failed: "Retry",
      done:
        t.result?.score == null ? "Teacher review" : "AI  " + t.result.score,
    };
    const badge = btn(
      label[t.state],
      () => {
        if (t.state === "failed") {
          t.state = "queued";
          pump(queueEpoch);
          return;
        }
        const row = d.rows.find((r) => r.id === t.rid);
        advice(
          row,
          d.regions.filter((g) => g.row === t.rid),
        );
      },
      "badge " + t.state,
    );
    badge.disabled = ["queued", "running", "missing"].includes(t.state);
    badge.title = t.error || t.result?.reason || label[t.state];
    box.append(badge);
    if (t.state === "done" && t.result?.score != null) {
      const accept = btn(
        "Use mark",
        () => {
          const field = box.closest("td").querySelector("input");
          if (
            field.value !== "" &&
            Number(field.value) !== t.result.score &&
            !confirm("Replace the awarded mark with this suggestion?")
          )
            return;
          field.value = t.result.score;
          field.dispatchEvent(new Event("change"));
        },
        "accept",
      );
      box.append(accept);
    }
  }
}
async function pump(epoch) {
  if (epoch !== queueEpoch || activeTask || paused) return;
  if (asking) {
    setTimeout(() => pump(epoch), 500);
    return;
  }
  const t = tasks.find((task) => task.state === "queued");
  if (!t) {
    paintTasks();
    return;
  }
  activeTask = t;
  t.state = "running";
  paintTasks();
  try {
    await pending;
    if (epoch !== queueEpoch || !tasks.includes(t)) return;
    if (unsaved) throw Error("Save edits before retrying.");
    t.result = await api("/" + t.id + "/suggest/" + t.rid, "POST", {
      revision: t.id === job ? d.revision : t.revision,
      subject: t.subject,
      automatic: true,
    });
    t.state = "done";
    if (tasks.includes(t) && selectedRow?.id === t.rid && $("advice").open)
      showResult(t.result);
  } catch (e) {
    if (
      e.status === 409 &&
      tasks.includes(t) &&
      epoch === queueEpoch &&
      (t.retries || 0) < 3
    ) {
      t.retries = (t.retries || 0) + 1;
      t.state = "queued";
      await delay(1500);
    } else {
      t.state = "failed";
      t.error = e.message;
    }
  } finally {
    activeTask = null;
    if (job && tasks.length) {
      paintTasks();
      setTimeout(() => pump(queueEpoch), 80);
    }
  }
}
$("pause").onclick = () => {
  paused = !paused;
  paintTasks();
  pump(queueEpoch);
};
$("retry").onclick = () => {
  for (const t of tasks)
    if (t.state === "failed") {
      t.state = "queued";
      t.retries = 0;
    }
  paused = false;
  pump(queueEpoch);
};
(async () => {
  const status = await auth("session");
  if (!status.authenticated) {
    $("login").hidden = false;
    $("username").focus();
    return;
  }
  if (status.user.role === "ADMIN") {
    location.replace("/admin/");
    return;
  }
  if (sessionStorage.getItem("owner") !== status.user.id)
    sessionStorage.removeItem("classroom");
  sessionStorage.setItem("owner", status.user.id);
  const saved = sessionStorage.getItem("classroom");
  if (!saved) {
    classStep();
    return;
  }
  setClass(JSON.parse(saved));
  const path = location.hash.slice(1);
  if (/^[a-f0-9]{16}$/.test(path)) openJob(path);
  else if (/^(roster|results)\/[a-f0-9]{16}$/.test(path)) {
    const [view, id] = path.split("/");
    showList(id, view === "results");
  } else home();
})().catch(error);
