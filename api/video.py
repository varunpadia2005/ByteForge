"""A single public YouTube video per request. No cookies or arbitrary upstream URLs."""
import base64
import json
import re
import shutil
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

import imageio_ffmpeg
import yt_dlp

LIMIT = 128 * 1024 * 1024
slots = threading.BoundedSemaphore(2)


class handler(BaseHTTPRequestHandler):
    def emit(self, **event):
        self.wfile.write((json.dumps(event, allow_nan=False) + "\n").encode())
        self.wfile.flush()

    def do_POST(self):
        try:
            if self.headers.get("Sec-Fetch-Site") not in (None, "same-origin"):
                raise ValueError
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length < 512 or self.headers.get("X-ByteForge") != "web":
                raise ValueError
            req = json.loads(self.rfile.read(length))
            video = req["id"]
            height = int(req["height"])
            if (not re.fullmatch(r"[A-Za-z0-9_-]{11}", video)
                    or height not in (0, 480, 720, 1080, 2160)
                    or req["authorized"] is not True):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            self.send_error(400, "Invalid video request")
            return
        if not slots.acquire(False):
            self.send_error(429, "Busy")
            return
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.send_header("Cache-Control", "private, no-store")
            self.end_headers()
            self.emit(stage="Checking YouTube formats")
            with tempfile.TemporaryDirectory() as temp:
                self.download(Path(temp), video, height)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            message = str(exc).lower()
            if "limit" in message:
                reason = "This video exceeds the hosted size or time limit."
            elif any(k in message for k in ("bot", "sign in", "403", "429", "confirm")):
                reason = "YouTube blocked the cloud request. For your uploads, use YouTube Studio."
            else:
                reason = "No downloadable video with audio was available from YouTube."
            self.emit(error=reason)
        finally:
            slots.release()

    def download(self, folder, video, height):
        ffmpeg = folder / "ffmpeg"
        ffmpeg.symlink_to(imageio_ffmpeg.get_ffmpeg_exe())
        last = 0
        started = time.monotonic()

        def progress(data):
            nonlocal last
            now = time.monotonic()
            if now - started > 150 or sum(p.stat().st_size for p in folder.glob("media*")) > LIMIT:
                raise ValueError("limit exceeded")
            if now - last < .4:
                return
            last = now
            info = data.get("info_dict") or {}
            track = "audio" if info.get("vcodec") == "none" else "video"
            self.emit(stage="Fetching " + track, height=info.get("height"),
                      received=data.get("downloaded_bytes"), total=data.get("total_bytes"),
                      speed=data.get("speed"), eta=data.get("eta"))

        def validate(info, **kwargs):
            if info.get("is_live") or (info.get("duration") or 0) > 1800:
                raise ValueError("duration limit")
            if (info.get("filesize") or 0) > LIMIT:
                raise ValueError("size limit")

        def post(data):
            if data.get("postprocessor") == "Merger" and data["status"] == "started":
                self.emit(stage="Merging video and audio")

        cap = f"[height<={height}]" if height else ""
        options = dict(
            format=f"bv*{cap}+ba/b{cap}", format_sort=["res", "fps", "proto"],
            noplaylist=True, quiet=True, no_warnings=True, noprogress=True,
            cachedir=False, socket_timeout=10, retries=1, extractor_retries=1,
            fragment_retries=1, skip_unavailable_fragments=False,
            progress_hooks=[progress], postprocessor_hooks=[post],
            match_filter=validate, max_filesize=LIMIT,
            ffmpeg_location=str(ffmpeg), outtmpl=str(folder / "media.%(ext)s"),
            js_runtimes={k: {"path": shutil.which(k)} for k in ("node","deno") if shutil.which(k)},
        )
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info("https://www.youtube.com/watch?v=" + video)
        self.emit(stage="Verifying both tracks")
        files = [p for p in folder.glob("media.*") if p.suffix in (".mp4",".webm",".mkv",".mov")]
        if len(files) != 1 or not 0 < files[0].stat().st_size <= LIMIT:
            raise ValueError("output limit or incomplete download")
        path = files[0]
        subprocess.run([str(ffmpeg), "-v", "error", "-i", str(path), "-map", "0:v:0",
                        "-map", "0:a:0", "-t", "0.2", "-f", "null", "-"], check=True, timeout=15)
        name = re.sub(r'[^\w .()-]', '_', info.get("title") or video)[:120] + path.suffix
        self.emit(stage="Receiving file", height=info.get("height"), total=path.stat().st_size, name=name)
        with path.open("rb") as f:
            while chunk := f.read(192 * 1024):
                self.emit(chunk=base64.b64encode(chunk).decode())
        self.emit(stage="Ready", done=True)
