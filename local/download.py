"""Download one permitted public video into an isolated job directory."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import yt_dlp

def main():
    request = json.load(sys.stdin)
    ffmpeg = Path(sys.prefix) / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
    if not ffmpeg.exists():
        shutil.copy2(imageio_ffmpeg.get_ffmpeg_exe(), ffmpeg)
    cap = request["height"]
    limit = f"[height<={cap}]" if cap else ""
    options = {
        "format": f"bv{limit}+ba/b{limit}",
        "noplaylist": True,
        "outtmpl": "media.%(ext)s",
        "ffmpeg_location": str(ffmpeg),
        "js_runtimes": {"node": {"path": request["node"]}},
        "quiet": True,
        "no_warnings": True,
        "socket_timeout": 20,
        "retries": 2,
        "fragment_retries": 2,
        "max_filesize": 1024**3,
        "playlist_items": "1",
        "noprogress": True,
        "match_filter": lambda info, **kw: "Live broadcasts are unsupported" if info.get("is_live") else None,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(request["url"], download=True)
    files = [p for p in Path.cwd().glob("media.*") if p.suffix in (".mp4",".webm",".mkv",".mov",".flv",".3gp")]
    if len(files) != 1:
        raise ValueError("Expected one video with audio")
    path = files[0]
    # Verify both tracks without transcoding the download.
    subprocess.run([str(ffmpeg), "-v", "error", "-i", str(path), "-map", "0:v:0", "-map", "0:a:0", "-t", "0.1", "-c", "copy", "-f", "null", "-"], check=True)
    Path("result.json").write_text(json.dumps({"file":path.name,"title":info.get("title") or "ByteForge", "height":info.get("height")}), encoding="utf8")

if __name__ == "__main__":
    main()
