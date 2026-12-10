"""Builds single-file versions of each game: dist/single/<game>/index.html (CSS and JS inlined)."""
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
for game in ["ludo-utsav", "snakes-ladders", "core-diver", "orbit-leap"]:
    src = root / game
    html = (src / "index.html").read_text()
    def css(m):
        return "<style>\n" + (src / m.group(1)).read_text() + "\n</style>"
    def js(m):
        code = (src / m.group(1)).read_text()
        assert "</script" not in code
        return "<script>\n" + code + "\n</script>"
    html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, html)
    html = re.sub(r'<script src="(?!https?:)([^"]+)"></script>', js, html)
    out = root / "dist" / "single" / game
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.html").write_text(html)
    print(game, len(html), "bytes")
