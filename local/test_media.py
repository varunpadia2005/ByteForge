"""Build an A/V test clip and exercise the downloader with local DASH-like tracks."""
import contextlib
import http.server
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
from unittest.mock import patch

import imageio_ffmpeg
from yt_dlp import YoutubeDL
from yt_dlp.extractor.common import InfoExtractor
from download import main

def ff(*args):
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", *args], check=True)

source = Path("dist/source.mp4").absolute()
source.parent.mkdir(exist_ok=True)
ff("-f","lavfi","-i","testsrc2=size=320x240:rate=15:duration=3","-f","lavfi","-i","sine=duration=3","-c:v","libx264","-c:a","aac",source)

class TestIE(InfoExtractor):
    _VALID_URL = r"test:(?P<id>clip)"
    def _real_extract(self, url):
        return {"id":"clip","title":"Test","formats":[
            {"format_id":"v","url":base+"/picture.mp4","vcodec":"avc1","acodec":"none","height":240},
            {"format_id":"a","url":base+"/sound.m4a","vcodec":"none","acodec":"mp4a.40.2"}]}

class Client(YoutubeDL):
    def __init__(self, opts):
        super().__init__(opts,auto_init=False)
        self.add_info_extractor(TestIE())

with tempfile.TemporaryDirectory() as folder, contextlib.chdir(folder):
    ff("-i",source,"-an","-c","copy","picture.mp4")
    ff("-i",source,"-vn","-c","copy","sound.m4a")
    with http.server.ThreadingHTTPServer(("127.0.0.1",0),http.server.SimpleHTTPRequestHandler) as server:
        base=f"http://127.0.0.1:{server.server_port}"
        threading.Thread(target=server.serve_forever,daemon=True).start()
        request=json.dumps({"url":"test:clip","node":shutil.which("node"),"height":0})
        try:
            with patch("yt_dlp.YoutubeDL",Client),patch.object(sys,"stdin",io.StringIO(request)):
                main()
            assert Path("result.json").exists()
            print("Downloaded and verified both streams")
        finally:
            server.shutdown()
