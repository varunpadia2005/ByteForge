"""A single public YouTube video per request. No cookies or arbitrary upstream URLs."""
import base64
import gzip
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import yt_dlp

LIMIT = 128 * 1024 * 1024
slots = threading.BoundedSemaphore(2)


class ProviderError(Exception):
    pass


class FormatDenied(ProviderError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def vidfetch(folder, video, height, key, emit):
    client = build_opener(NoRedirect())
    client.addheaders = [("User-Agent", "ByteForge/1.0 (+https://byteforge-five-liard.vercel.app)")]
    deadline = time.monotonic() + 150

    def remaining():
        seconds = deadline - time.monotonic()
        if seconds <= 0:
            raise ProviderError("VidFetch took too long to prepare the video.")
        return min(seconds, 20)

    def request(path, body=None):
        req = Request("https://api.vidfetch.dev/v1/downloads" + path,
                      data=json.dumps(body).encode() if body else None,
                      headers={"Authorization": "Bearer " + key.strip(), "Content-Type": "application/json",
                               "Accept": "application/json"})
        try:
            with client.open(req, timeout=remaining()) as response:
                return json.loads(response.read(512 * 1024))
        except HTTPError as exc:
            action = "status check" if path else "job creation"
            code = "non-JSON response"
            try:
                detail = json.loads(exc.read(8192)).get("detail")
                code = "access denied"
                if isinstance(detail, dict) and re.fullmatch("[a-z_]{2,48}", str(detail.get("code"))):
                    code = detail["code"]
                elif isinstance(detail, str) and "verif" in detail.lower():
                    code = "verification required"
            except (ValueError, AttributeError):
                pass
            if not path and code == "format_not_allowed":
                raise FormatDenied("This resolution is unavailable on the VidFetch plan. Choose Best.") from exc
            raise ProviderError(f"VidFetch rejected {action} (HTTP {exc.code}, {code}).") from exc

    emit(stage="Requesting video with audio from VidFetch")
    for tier in ([height] if height else [2160, 1440, 1080, 720, 480, 360, 240, 144]):
        emit(stage=f"Requesting {tier}p with audio")
        try:
            job = request("", {"url": "https://www.youtube.com/watch?v=" + video,
                               "format": f"{tier}p"})
            break
        except FormatDenied:
            if height:
                raise
    else:
        raise ProviderError("VidFetch did not allow any video resolution.")
    ident = job["id"]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", ident):
        raise ProviderError("VidFetch returned an invalid job.")
    while job["status"] != "completed":
        if job["status"] in ("failed", "cancelled", "canceled", "expired"):
            raise ProviderError("VidFetch could not prepare this video.")
        emit(stage="VidFetch · waiting for video and audio")
        time.sleep(min(3, remaining()))
        job = request("/" + ident)

    url = urlsplit(job["download_url"])
    host = url.hostname or ""
    if (url.scheme != "https" or url.port not in (443, None) or url.username is not None
            or not host.endswith((".vidfetch.dev", ".r2.cloudflarestorage.com",
                                  ".amazonaws.com", ".storage.googleapis.com"))):
        raise ProviderError("VidFetch returned an unsupported storage address.")
    with client.open(url.geturl(), timeout=remaining()) as response:
        total = int(response.headers.get("Content-Length", 0))
        if total > LIMIT:
            raise ProviderError("Video exceeds 128 MB. Choose a lower resolution.")
        with (folder / "media.mp4").open("wb") as out:
            while chunk := response.read(256 * 1024):
                remaining()
                if out.tell() + len(chunk) > LIMIT:
                    raise ProviderError("Video exceeds 128 MB. Choose a lower resolution.")
                out.write(chunk)
                emit(stage="Fetching video with audio", received=out.tell(), total=total or None)
            if not out.tell() or (total and out.tell() != total):
                raise ProviderError("VidFetch sent an incomplete video.")
    return job


def tool(folder, name):
    binary = folder / name
    with gzip.open(Path(__file__).with_name(name + ".gz"), "rb") as src, binary.open("wb") as dst:
        shutil.copyfileobj(src, dst)
    binary.chmod(0o700)
    return binary


class handler(BaseHTTPRequestHandler):
    frontend = None

    def end_headers(self):
        if self.frontend and self.headers.get("Origin") == self.frontend:
            self.send_header("Access-Control-Allow-Origin", self.frontend)
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-ByteForge")
            self.send_header("Vary", "Origin")
        super().end_headers()

    def do_OPTIONS(self):
        if self.path != "/api/video" or not self.frontend or self.headers.get("Origin") != self.frontend:
            return self.send_error(403)
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path != "/health" or not self.frontend:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"status": "ready", "api": 5,
                                    "vidfetch": bool(os.getenv("VIDFETCH_API_KEY"))}).encode())

    def emit(self, **event):
        self.wfile.write((json.dumps(event, allow_nan=False) + "\n").encode())
        self.wfile.flush()

    def do_POST(self):
        try:
            if self.frontend:
                if self.path != "/api/video" or self.headers.get("Origin") != self.frontend:
                    return self.send_error(403)
            elif self.headers.get("Sec-Fetch-Site") not in (None, "same-origin"):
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
            with tempfile.TemporaryDirectory() as temp:
                self.download(Path(temp), video, height)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            message = str(exc).lower()
            if isinstance(exc, ProviderError):
                reason = str(exc)
            elif "sign in" in message or "not a bot" in message:
                reason = "YouTube blocked the cloud request with a sign-in check. For your own video, download it in YouTube Studio and open it in Make shorts."
            elif "429" in message or "rate limit" in message:
                reason = "YouTube is limiting requests. Please try later."
            elif "limit" in message:
                reason = "This video exceeds the hosted size or time limit. Try a lower resolution or a shorter video."
            elif "403" in message:
                reason = "YouTube denied access to the media streams."
            elif "timed out" in message or "timeout" in message:
                reason = "YouTube timed out before the streams were ready."
            elif "requested format" in message or "no video formats" in message:
                reason = "YouTube returned no accessible formats with both video and audio."
            elif "certificate" in message or "ssl" in message:
                reason = "The video server could not verify the connection to YouTube."
            elif "network" in message or "unable to download" in message:
                reason = "The video server could not reach YouTube."
            elif isinstance(exc, subprocess.SubprocessError):
                reason = "The video engine could not complete this request."
            else:
                reason = f"No downloadable video with audio was available from YouTube ({type(exc).__name__})."
            self.emit(error=reason)
        finally:
            slots.release()

    def download(self, folder, video, height):
        self.emit(stage="Preparing video engine")
        ffmpeg = shutil.which("ffmpeg") if self.frontend else tool(folder, "ffmpeg")
        key = os.getenv("VIDFETCH_API_KEY") if self.frontend else None
        if key:
            try:
                info = vidfetch(folder, video, height, key, self.emit)
            except HTTPError as exc:
                raise ProviderError(f"VidFetch rejected the request (HTTP {exc.code}).") from exc
            except (ProviderError, BrokenPipeError, ConnectionResetError):
                raise
            except Exception as exc:
                raise ProviderError("Could not retrieve the video from VidFetch.") from exc
            probe = json.loads(subprocess.check_output([
                "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
                "-show_streams", "-show_format", "-of", "json", str(folder / "media.mp4")
            ], timeout=12))
            if float(probe["format"]["duration"]) > 1800:
                raise ValueError("duration limit")
            for stream in probe["streams"]:
                if stream["codec_type"] == "video":
                    info.update(height=stream["height"], vcodec=stream["codec_name"])
                elif stream["codec_type"] == "audio":
                    info.update(acodec=stream["codec_name"])
            if not info.get("acodec") or not info.get("vcodec"):
                raise ProviderError("VidFetch did not return both video and audio.")
            return self.deliver(folder, video, info, ffmpeg)
        last = 0
        last_track = None
        started = time.monotonic()

        def progress(data):
            nonlocal last, last_track
            now = time.monotonic()
            if now - started > 150 or sum(p.stat().st_size for p in folder.glob("media*")) > LIMIT:
                raise ValueError("limit exceeded")
            info = data.get("info_dict") or {}
            track = "audio" if info.get("vcodec") == "none" else "video"
            if now - last < .4 and last_track == track and data["status"] != "finished":
                return
            last, last_track = now, track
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
        runtimes = {k: {"path": shutil.which(k)} for k in ("node", "deno") if shutil.which(k)}
        if not runtimes:
            node = tool(folder, "node")
            if Path(__file__).with_name("libatomic.so.1.gz").is_file():
                tool(folder, "libatomic.so.1")
                # Keep the library path private to the Node child process.
                binary = node.rename(folder / "node-bin")
                node.write_text(f'#!/bin/sh\nexport LD_LIBRARY_PATH="{folder}:$LD_LIBRARY_PATH"\nexec "{binary}" "$@"\n')
                node.chmod(0o700)
            subprocess.run([str(node), "--version"], check=True, timeout=6)
            runtimes["node"] = {"path": str(node)}
        subprocess.run([str(ffmpeg), "-version"], stdout=subprocess.DEVNULL, check=True, timeout=6)
        self.emit(stage="Checking YouTube formats")
        print("Downloader runtimes:", ", ".join(runtimes) or "none")
        options = dict(
            format=f"bv*{cap}+ba/b{cap}", format_sort=["res", "fps", "br", "proto"],
            merge_output_format="mp4",
            noplaylist=True, quiet=True, no_warnings=True, noprogress=True,
            cachedir=False, socket_timeout=10, retries=1, extractor_retries=1,
            fragment_retries=1, skip_unavailable_fragments=False,
            progress_hooks=[progress], postprocessor_hooks=[post],
            match_filter=validate, max_filesize=LIMIT,
            ffmpeg_location=str(ffmpeg), outtmpl=str(folder / "media.%(ext)s"),
            js_runtimes=runtimes,
        )
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info("https://www.youtube.com/watch?v=" + video)
        self.deliver(folder, video, info, ffmpeg)

    def deliver(self, folder, video, info, ffmpeg):
        self.emit(stage="Verifying both tracks")
        files = [p for p in folder.glob("media.*") if p.suffix in (".mp4",".webm",".mkv",".mov")]
        if len(files) != 1 or not 0 < files[0].stat().st_size <= LIMIT:
            raise ValueError("output limit or incomplete download")
        path = files[0]
        subprocess.run([str(ffmpeg), "-xerror", "-v", "error", "-i", str(path), "-map", "0:v:0",
                        "-map", "0:a:0", "-t", "0.2", "-f", "null", "-"], check=True, timeout=15)
        name = re.sub(r'[^\w .()-]', '_', info.get("title") or video)[:120] + path.suffix
        formats = " + ".join(codec.split(".")[0].upper() for codec in
                             (info.get("vcodec"), info.get("acodec")) if codec and codec != "none")
        self.emit(stage="Receiving file", height=info.get("height"), formats=formats,
                  total=path.stat().st_size, name=name)
        with path.open("rb") as f:
            while chunk := f.read(192 * 1024):
                self.emit(chunk=base64.b64encode(chunk).decode())
        self.emit(stage="Ready", done=True)


if __name__ == "__main__":
    handler.frontend = os.environ.get("FRONTEND_ORIGIN", "https://byteforge-five-liard.vercel.app").rstrip("/")
    if not handler.frontend.startswith("https://"):
        raise ValueError("Set FRONTEND_ORIGIN to the HTTPS site origin")
    for command in (["ffmpeg", "-version"], ["node", "--version"]):
        subprocess.run(command, check=True, timeout=10, stdout=subprocess.DEVNULL)
    address = (os.getenv("BIND_HOST", "0.0.0.0"), int(os.getenv("PORT", "8080")))
    ThreadingHTTPServer(address, handler).serve_forever()
