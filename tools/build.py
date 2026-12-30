"""Tạo thư mục _site để đăng lên GitHub Pages.

index.html có thể là bất kỳ file HTML nào: phần ứng dụng (manifest, icon, pwa.js)
được tự gắn vào nếu còn thiếu, và mỗi bản có một số phiên bản theo nội dung.
"""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "_site"
COPY = ["pwa.js", "mobile.css", "sw.js", "manifest.webmanifest", "icons", "vendor"]

html = (ROOT / "index.html").read_text(encoding="utf-8-sig")
if not re.search(r"<head[^>]*>", html, re.I) or not re.search(r"</html>\s*$", html, re.I):
    sys.exit("index.html không phải trang HTML hoàn chỉnh (thiếu <head> hoặc </html>). Bản cũ được giữ nguyên.")

if 'src="pwa.js"' not in html:
    snippet = (ROOT / "tools/pwa-head.html").read_text(encoding="utf-8")
    html = re.sub(r"</head>", lambda m: snippet + m.group(0), html, count=1, flags=re.I)
    if 'src="pwa.js"' not in html:
        sys.exit("index.html thiếu thẻ </head>. Bản cũ được giữ nguyên.")

if "viewport-fit" not in html:
    html = re.sub(r'(<meta name="viewport" content="[^"]*)"', r'\1, viewport-fit=cover"', html, count=1)

# Dùng bản PeerJS kèm trong repo thay vì tải từ CDN.
html = html.replace("https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js", "vendor/peerjs.min.js")

# Chờ lâu hơn cho mạng 4G, và báo lỗi nói rõ phải làm gì.
html = html.replace(
    "reject(new Error('Không tìm thấy phòng mã ' + this.roomCode)), 10000)",
    "reject(new Error('Hai máy không nối được với nhau. Cả hai hãy thử dùng Wi-Fi rồi vào lại phòng.')), 25000)",
)
html = html.replace(
    "'Không tìm thấy phòng mã ' + this.roomCode + '.'",
    "'Chưa thấy phòng ' + this.roomCode + '. Nhờ chủ phòng mở lại game trên màn hình, rồi bấm Vào phòng lần nữa.'",
)

# Avatar do người khác gửi qua mạng, nên phải thoát HTML trước khi chèn vào trang.
if "function escapeHtml(" in html:
    html = re.sub(r"\$\{(\w+\.avatar)\}", r"${escapeHtml(\1)}", html)

digest = hashlib.sha256(html.encode())
for name in COPY:
    path = ROOT / name
    for f in sorted(path.rglob("*")) if path.is_dir() else [path]:
        if f.is_file():
            digest.update(f.read_bytes())
digest.update((ROOT / "net.js").read_bytes())
version = digest.hexdigest()[:12]

html = re.sub(r"<head[^>]*>", lambda m: m.group(0) + f'\n  <meta name="app-version" content="{version}" />', html, count=1, flags=re.I)

shutil.rmtree(OUT, ignore_errors=True)
OUT.mkdir()
for name in COPY:
    src = ROOT / name
    (shutil.copytree if src.is_dir() else shutil.copy)(src, OUT / name)
peer = OUT / "vendor/peerjs.min.js"
peer.write_text(peer.read_text(encoding="utf-8") + "\n" + (ROOT / "net.js").read_text(encoding="utf-8"), encoding="utf-8")
(OUT / "index.html").write_text(html, encoding="utf-8")
(OUT / "version.json").write_text(json.dumps({"version": version}))
sw = (OUT / "sw.js").read_text(encoding="utf-8")
(OUT / "sw.js").write_text(sw.replace("__VERSION__", version), encoding="utf-8")
print("Đã tạo bản", version)
