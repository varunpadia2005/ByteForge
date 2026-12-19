"""Exercise standalone HTTP routing without contacting YouTube."""
import json
import sys
import threading
from http.client import HTTPConnection
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from api.video import handler, ThreadingHTTPServer


class TestHandler(handler):
    frontend = "https://byteforge-five-liard.vercel.app"

    def download(self, folder, video, height):
        self.emit(stage="accepted", height=height, id=video)


with ThreadingHTTPServer(("127.0.0.1", 0), TestHandler) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def check(method, code, origin=TestHandler.frontend, authorized=True, path="/api/video"):
        client = HTTPConnection(*server.server_address, timeout=5)
        data = json.dumps(dict(id="DTi8wZ1a1TA", height=0, authorized=authorized))
        client.request(method, path, data if method=="POST" else None,
                       {"Origin": origin, "X-ByteForge":"web", "Content-Type":"application/json",
                        "Sec-Fetch-Site":"cross-site"})
        response = client.getresponse()
        assert response.status == code, response.status
        allow = response.getheader("Access-Control-Allow-Origin")
        assert allow == (origin if origin == TestHandler.frontend else None)
        payload=response.read()
        client.close()
        return payload

    assert json.loads(check("GET",200,path="/health"))["status"] == "ready"
    check("OPTIONS",204)
    check("OPTIONS",403,"https://example.org")
    check("POST",403,"https://example.org")
    check("POST",400,authorized=False)
    assert json.loads(check("POST",200))["id"]=="DTi8wZ1a1TA"
    server.shutdown()
    print("Health, cross-origin preflight, origin restriction, permission and stream passed")
