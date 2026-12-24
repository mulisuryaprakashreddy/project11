"""Build a static local review gallery from the saved study outputs."""
from html import escape
import json
from pathlib import Path
from statistics import median

ROOT = Path(__file__).parent / "study"
SETS = [(42, "baseline"), (873, "holdout-before"), (3951, "before-3951"), (6173, "before-6173")]


def load(folder):
    return json.loads((folder / "results.json").read_text(encoding="utf8"))


def link(path, title):
    assert path.is_file(), path
    return f'<a href="{path.relative_to(ROOT).as_posix()}">{escape(title)}</a>'


def gallery(folder, regions, passed=None):
    body = []
    for i, region in enumerate(regions):
        path = folder / (f"crop-{i:02}.png" if passed is not None else f"crop-{i}.png")
        assert path.is_file(), path
        url = path.relative_to(ROOT).as_posix()
        tag = region["row"]
        cls = "bad" if passed is not None and tag not in passed else ""
        review = escape(" · ".join(region["review"]))
        body.append(f'<figure class="{cls}"><figcaption>{escape(tag or "Unassigned")}'
                    f' <small>{review}</small></figcaption>'
                    f'<a href="{url}"><img loading="lazy" alt="Answer crop" src="{url}"></a></figure>')
    return '<div class="grid">' + "".join(body) + "</div>"


def main():
    rows, pages, times = [], [], []
    for seed, before in SETS:
        total = passed = prior = 0
        for case in range(18):
            folder = ROOT / f"release-{seed}" / f"page-{case:02}"
            current = load(folder)
            times.append(current["seconds"])
            tags = current["tags"]
            total += len(tags)
            passed += len(current["passed"])
            missing = [t for t in tags if t not in current["passed"]]
            old = ""
            if before:
                previous = ROOT / before / folder.name
                orig = load(previous)
                assert tags == orig["tags"]
                prior += len(orig["passed"])
                if set(orig["passed"]) != set(current["passed"]):
                    old = ('<details><summary>Original captures</summary>'
                           + gallery(previous, orig["regions"], orig["passed"]) + '</details>')
            status = "Check " + ", ".join(missing) if missing else "Passed"
            title = f"Seed {seed} · Page {case:02} · {status}"
            links = link(folder/"s.pdf", "Student PDF") + " · " + link(folder/"results.json", "Measurements")
            block = (f'<details {"open" if missing else ""}><summary>{title}</summary>'
                     f'<p>{links} &nbsp; Expected order &nbsp; {", ".join(tags)}</p>'
                     + gallery(folder, current["regions"], current["passed"]) + old + "</details>")
            pages.append((not missing, block))
        rows.append(f'<tr><td>{seed}</td><td>{str(prior) + " / " + str(total) if before else "—"}'
                    f'</td><td>{passed} / {total}</td><td>{passed/total:.1%}</td></tr>')
    extra = []
    for name in ("numeric", "subparts", "unknown"):
        folder = ROOT / "continuation" / name
        extra.append(f'<details><summary>Two pages · {name}</summary>'
                     + link(folder/"s.pdf", "Student PDF") + gallery(folder, load(folder)) + "</details>")
    html = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Paperbench | Student capture study</title>
<style>
body{max-width:1080px;margin:40px auto;padding:0 18px;background:#f4f6f6;color:#182e36;font:16px/1.5 system-ui}
h1,h2{letter-spacing:-.03em}p{max-width:80ch}a{color:#006759}table{width:100%;background:white;border-collapse:collapse}
th,td{text-align:left;padding:10px;border-bottom:1px solid #d8e1e3}
details{background:white;margin:10px 0;padding:14px;border:1px solid #d8e1e3;border-radius:8px}
summary{cursor:pointer;font-weight:600}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr));gap:12px}
figure{margin:0;padding:10px;border:1px solid #d8e1e3}.bad{border:2px solid #a73a1d}
img{width:100%;display:block;margin-top:8px}small{color:#52666d;font-weight:400}figcaption{font-weight:600}
</style><h1>Student capture study</h1>
<p>Each set uses the same 18 configurations with different order, positions and content.
Seeds 42, 873 and 3951 guided changes. Seed 6173 checks a fresh shuffle.
These pages use distorted handwriting fonts.
Real student accuracy remains unknown.</p>
<table><tr><th>Seed</th><th>Before</th><th>After</th><th>Pass rate</th></tr>""" + "".join(rows) + f"""</table>
<p>A pass requires one correctly linked crop with at least 99% of that answer’s ink and at most 1% ink from other answers.
Blank space and notebook lines do not count. The student processor received the exam IDs, without locations or answer order.
Median processing time was {median(times):.1f} seconds per page on this computer.</p>
<h2>Two-page checks</h2><p>These separate checks cover continuation links and an unrecognized number. They are excluded from the table.</p>""" + "".join(extra) + """
<h2>Answer screenshots</h2><p>Pages with missed answers appear first. Select any screenshot to open it at full size.
Review flags come from the application. Red outlines show crop failures or unassigned material.</p>""" + "".join(
        html for _,html in sorted(pages, key=lambda pair: pair[0])) + "</html>"
    (ROOT/"index.html").write_text(html, encoding="utf8")
    print(rows, median(times))


if __name__ == "__main__":
    main()
