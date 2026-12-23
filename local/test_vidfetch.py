import io
import json
import tempfile
import unittest
from urllib.error import HTTPError
from pathlib import Path
from unittest.mock import patch, Mock
import sys

with patch.dict(sys.modules, {"yt_dlp": Mock()}):
    from api import video


class ProviderTest(unittest.TestCase):
    def test_best_only_steps_down_on_plan_denial(self):
        attempts = []

        def respond(req, **kwargs):
            tier = json.loads(req.data)["format"]
            attempts.append(tier)
            if tier == "720p":
                return io.BytesIO(b'{"id":"dl_test","status":"completed","download_url":"https://test.vidfetch.dev/media"}')
            raise HTTPError(req.full_url, 402, "Denied", {}, io.BytesIO(
                b'{"detail":{"code":"format_not_allowed"}}'))

        with tempfile.TemporaryDirectory() as folder, patch.object(video, "build_opener") as opener:
            media = io.BytesIO(b"test")
            media.headers = {"Content-Length": "4"}
            opener.return_value.open.side_effect = lambda req, **kw: (
                media if isinstance(req, str) else respond(req, **kw))
            video.vidfetch(Path(folder), "DTi8wZ1a1TA", 0, "fake", Mock())
            self.assertEqual(attempts, ["2160p", "1440p", "1080p", "720p"])
            with self.assertRaises(video.FormatDenied):
                video.vidfetch(Path(folder), "DTi8wZ1a1TA", 1080, "fake", Mock())
            self.assertEqual(attempts[4:], ["1080p"])

    def retrieve(self, address="https://test.vidfetch.dev/media", size=4, height=0):
        media = io.BytesIO(b"test")
        media.headers = {"Content-Length": str(size)}
        with tempfile.TemporaryDirectory() as folder, patch.object(video.time, "sleep"), patch.object(video, "build_opener") as opener:
            fetch = opener.return_value.open
            fetch.side_effect = [
                io.BytesIO(b'{"id":"dl_test","status":"queued"}'),
                io.BytesIO(json.dumps({"status":"completed","download_url":address}).encode()),
                media
            ]
            video.vidfetch(Path(folder), "DTi8wZ1a1TA", height, "fake", Mock())
            self.assertEqual(json.loads(fetch.call_args_list[0].args[0].data)["format"], f"{height or 2160}p")
            self.assertEqual(fetch.call_args_list[2].args, (address,))
            self.assertEqual((Path(folder) / "media.mp4").read_bytes(), b"test")

    def test_best(self):
        self.retrieve()

    def test_cap(self):
        self.retrieve(height=720)

    def test_short_response(self):
        with self.assertRaisesRegex(video.ProviderError, "incomplete"):
            self.retrieve(size=10)

    def test_untrusted(self):
        with self.assertRaisesRegex(video.ProviderError, "storage"):
            self.retrieve("https://test.vidfetch.dev.example.org/media")

    def test_limit(self):
        with self.assertRaisesRegex(video.ProviderError, "128 MB"):
            self.retrieve(size=video.LIMIT + 1)
