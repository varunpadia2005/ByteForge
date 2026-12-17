"""Download one permitted public video into an isolated job directory."""
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import imageio_ffmpeg
import yt_dlp

def report(stage, **values):
    print(json.dumps(dict(stage=stage, **values)), flush=True)


def main():
    request = json.load(sys.stdin)
    ffmpeg = Path(sys.prefix) / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
    if not ffmpeg.exists():
        shutil.copy2(imageio_ffmpeg.get_ffmpeg_exe(), ffmpeg)
    cap = request["height"]
    limit = f"[height<={cap}]" if cap else ""
    report("Checking available formats")
    last = 0
    def progress(data):
        nonlocal last
        now = time.monotonic()
        if data["status"] == "downloading" and now-last < .3:
            return
        last = now
        info = data.get("info_dict") or {}
        track = "audio" if info.get("vcodec") == "none" else "video"
        if track == "video" and info.get("acodec") not in ("none", None):
            track = "video + audio"
        report("Downloaded " + track if data["status"] == "finished" else "Downloading " + track,
               received=data.get("downloaded_bytes"), total=data.get("total_bytes") or data.get("total_bytes_estimate"),
               speed=data.get("speed"), eta=data.get("eta"), height=info.get("height"))

    def post(data):
        if data.get("postprocessor") == "Merger" and data["status"] == "started":
            report("Merging video and audio")

    options = {
        "progress_hooks": [progress],
        "postprocessor_hooks": [post],
        "format_sort": ["res", "fps", "proto"],
        "skip_unavailable_fragments": False,
        "concurrent_fragment_downloads": 4,
        "extractor_retries": 1,
        "check_formats": "selected",
        "format": f"bv*{limit}+ba/b{limit}",
        "noplaylist": True,
        "outtmpl": "media.%(ext)s",
        "ffmpeg_location": str(ffmpeg),
        "js_runtimes": {"node": {"path": request["node"]}},
        "quiet": True,
        "no_warnings": True,
        "socket_timeout": 12,
        "retries": 2,
        "fragment_retries": 1,
        "max_filesize": 1024**3,
        "playlist_items": "1",
        "noprogress": True,
        "match_filter": lambda info, **kw: "Live broadcasts are unsupported" if info.get("is_live") else None,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(request["url"], download=True)
    report("Verifying video and audio")
    files = [p for p in Path.cwd().glob("media.*") if p.suffix in (".mp4",".webm",".mkv",".mov",".flv",".3gp")]
    if len(files) != 1:
        raise ValueError("Expected one video with audio")
    path = files[0]
    # Verify both tracks without transcoding the download.
    subprocess.run([str(ffmpeg), "-v", "error", "-i", str(path), "-map", "0:v:0", "-map", "0:a:0", "-t", "0.1", "-f", "null", "-"], check=True)
    if not path.stat().st_size:
        raise ValueError("Empty output")
    Path("result.json").write_text(json.dumps({"file":path.name,"title":info.get("title") or "ByteForge", "height":info.get("height")}), encoding="utf8")

if __name__ == "__main__":
    main()
