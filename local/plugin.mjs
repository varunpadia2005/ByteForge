import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { existsSync, createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const python = resolve(
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python",
);
const hosts = [
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "dailymotion.com",
  "reddit.com",
  "twitch.tv",
  "twitter.com",
  "x.com",
];
let running = false;
export function localLinks(server) {
  server.middlewares.use("/local/video", async (req, res) => {
    const fail = (code, message) => {
      res.statusCode = code;
      res.end(message);
    };
    const host = req.headers.host;
    if (
      !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) ||
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        req.socket.remoteAddress,
      ) ||
      req.headers.origin !== "http://" + host ||
      req.method !== "POST" ||
      req.headers["x-byteforge"] !== "local" ||
      req.headers["content-type"] !== "application/json"
    )
      return fail(403, "Local use only");
    if (!existsSync(python))
      return fail(503, "Run npm run setup:links in the project folder first.");
    if (running) return fail(409, "One download is already running.");
    running = true;
    let dir;
    try {
      let input = "";
      for await (const chunk of req) {
        input += chunk;
        if (input.length > 4096) return fail(400, "Link too long");
      }
      const request = JSON.parse(input);
      const url = new URL(request.url);
      if (
        !request.authorized ||
        url.protocol !== "https:" ||
        url.port ||
        url.username ||
        url.password ||
        !hosts.some(
          (h) => url.hostname === h || url.hostname.endsWith("." + h),
        ) ||
        ![0, 2160, 1080, 720, 480].includes(request.height)
      )
        return fail(
          400,
          "Select an authorized link from a supported site or use Direct file.",
        );
      dir = await mkdtemp(join(tmpdir(), "byteforge-"));
      const proc = spawn(python, [resolve("local/download.py")], {
        cwd: dir,
        windowsHide: true,
        timeout: 900000,
        stdio: ["pipe", "ignore", "pipe"],
      });
      const stop = () => proc.kill();
      res.once("close", stop);
      let reason = "";
      proc.stderr.on(
        "data",
        (chunk) => (reason = (reason + chunk).slice(-4000)),
      );
      proc.stdin.on("error", () => {});
      proc.stdin.end(
        JSON.stringify({
          url: url.href,
          height: request.height,
          node: process.execPath,
        }),
      );
      const code = await new Promise((ok, fail) => {
        proc.once("error", fail);
        proc.once("close", ok);
      });
      res.off("close", stop);
      if (code !== 0)
        return fail(
          422,
          /sign in|login|private/i.test(reason)
            ? "This site requires sign-in. Use its official download option."
            : "Could not obtain video with audio. Try Best available or use the creator download.",
        );
      const result = JSON.parse(
        await readFile(join(dir, "result.json"), "utf8"),
      );
      if (!/^media\.[a-z0-9]+$/.test(result.file)) throw Error();
      const path = join(dir, result.file);
      const ext = result.file.split(".")[1];
      res.setHeader(
        "Content-Type",
        ext === "mkv" ? "video/x-matroska" : "video/" + ext,
      );
      res.setHeader("Content-Length", (await stat(path)).size);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "X-Filename",
        encodeURIComponent(result.title.slice(0, 120) + "." + ext),
      );
      await pipeline(createReadStream(path), res);
    } catch {
      if (!res.headersSent)
        fail(500, "Local media helper failed. Check setup and link.");
    } finally {
      running = false;
      if (dir)
        await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(
          () => {},
        );
    }
  });
}
