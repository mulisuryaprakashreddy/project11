"""Two-sheet student capture integration check, run from ExamEvaluator."""
from pathlib import Path
import os
import json
from PIL import Image, ImageFont, ImageDraw
import engine
import server


def verify(folder, first, second, marker=""):
    folder.mkdir(exist_ok=True, parents=True)
    sheets = [Image.new("RGB", (1400, 1980), "white") for _ in range(2)]
    font = ImageFont.truetype(str(Path(os.environ["WINDIR"])/"Fonts"/"segoepr.ttf"), 49)
    def write(page, x, y, text):
        ImageDraw.Draw(sheets[page]).text((x,y), text, (40,46,110), font=font)
    write(0, 80, 1310, first)
    for i, line in enumerate(["Water evaporates from the lake.",
                              "Warm air rises and cools.",
                              "Small droplets form clouds.",
                              "The droplets grow in size.",
                              "When they become heavy,"]):
        write(0, 300, 1310+i*115, line)
    write(1, 80, 75, marker)
    write(1, 300, 75, "they fall as rain or snow.")
    write(1, 300, 175, "The cycle starts again.")
    write(1, 80, 425, second)
    write(1, 300, 425, "Plants absorb water through roots.")
    sheets[0].save(folder/"s.pdf",save_all=True,append_images=sheets[1:],resolution=160)
    tags = [engine.segment.parse(t,"s")[0] for t in (first,second)]
    keys = ["MAIN/"+t for t in tags]
    pages, regs = engine.process(folder, "s", {"mode":"balanced"}, keys, lambda *a:None)
    engine.match(regs,[dict(key=k,id=t) for k,t in zip(keys,tags)])
    for i,reg in enumerate(regs):
        with Image.open(folder/("s%d.png"%reg["page"])) as img:
            server.crop_pixels(img,server.pixel_box(reg["rect"],*img.size),reg.get("edges")).save(folder/f"crop-{i}.png")
    (folder/"results.json").write_text(json.dumps(regs,indent=2))
    actual = [(r["page"],r["row"]) for r in regs]
    print(folder,actual,flush=True)
    assert actual == [(1,tags[0]), (2,None if marker else tags[0]), (2,tags[1])]
    assert regs[1]["rect"][1] < .065 and .1 < regs[1]["rect"][3] < .21
    assert regs[2]["rect"][1] > .15


if __name__ == "__main__":
    root = Path("study/continuation")
    verify(root/"numeric","4)","5)")
    verify(root/"subparts","7(a)","7(b)")
    verify(root/"unknown","4)","5)","9)")
