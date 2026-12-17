import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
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
const tickets = new Map();
const clean = (dir) =>
  rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
function failure(reason) {
  if (/sign in|login|private/i.test(reason))
    return "Sign-in required. Use the creator download.";
  if (/timed out|timeout|no progress/i.test(reason))
    return "No progress. Check your connection and retry.";
  if (/403|429|forbidden/i.test(reason))
    return "The video host refused the request. Try the official download.";
  if (/too large|larger than max/i.test(reason))
    return "Stream exceeds 1 GB. Select a lower resolution.";
  if (/unavailable|not available/i.test(reason))
    return "Video or selected quality unavailable. Check the link or try Best available.";
  return "Could not retrieve both video and audio. Try a different quality or use the creator download.";
}
export function localLinks(server) {
  server.middlewares.use("/local/video", async (req, res) => {
    const fail = (code, message) => {
      res.statusCode = code;
      res.end(message);
    };
    const host = req.headers.host;
    if (req.method === "GET") {
      const item = tickets.get(req.url.slice(1));
      if (
        !item ||
        host !== item.host ||
        !["same-origin", "none"].includes(req.headers["sec-fetch-site"])
      )
        return fail(404, "Download expired");
      res.setHeader("Content-Type", item.type);
      res.setHeader("Content-Length", item.size);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader(
        "Content-Disposition",
        "attachment; filename*=UTF-8''" +
          encodeURIComponent(item.name).replaceAll("'", "%27"),
      );
      await pipeline(createReadStream(item.path), res).catch(() =>
        res.destroy(),
      );
      return;
    }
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
    let dir, watch;
    const send = (event) => {
      if (!res.destroyed) res.write(JSON.stringify(event) + "\n");
    };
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
      res.setHeader("Content-Type", "application/x-ndjson");
      res.setHeader("Cache-Control", "no-store, no-transform");
      send({ stage: "Starting local downloader" });
      const proc = spawn(python, [resolve("local/download.py")], {
        cwd: dir,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      const stop = () => {
        if (!proc.pid || proc.exitCode !== null || proc.signalCode !== null)
          return;
        if (process.platform === "win32")
          spawn("taskkill.exe", ["/pid", String(proc.pid), "/T", "/F"], {
            windowsHide: true,
            stdio: "ignore",
          }).on("error", () => proc.kill());
        else proc.kill();
      };
      let last = Date.now(),
        stalled = false,
        lastStage = "",
        lastBytes = 0;
      const lines = createInterface({ input: proc.stdout });
      lines.on("line", (line) => {
        try {
          const data = JSON.parse(line);
          if (typeof data.stage !== "string") return;
          if (data.stage !== lastStage || data.received > lastBytes)
            last = Date.now();
          lastStage = data.stage;
          lastBytes = data.received || 0;
          send(data);
        } catch {}
      });
      watch = setInterval(() => {
        if (Date.now() - last > 90000) {
          stalled = true;
          stop();
          clearInterval(watch);
        }
      }, 2000);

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
      clearInterval(watch);
      if (code !== 0) {
        send({ error: failure(stalled ? "no progress" : reason) });
        return res.end();
      }
      const result = JSON.parse(
        await readFile(join(dir, "result.json"), "utf8"),
      );
      if (!/^media\.[a-z0-9]+$/.test(result.file)) throw Error();
      const path = join(dir, result.file);
      const ext = result.file.split(".")[1];
      const size = (await stat(path)).size;
      const name =
        (result.title
          .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
          .slice(0, 120)
          .toWellFormed() || "ByteForge") +
        "." +
        ext;
      const token = randomUUID();
      const jobDir = dir;
      tickets.set(token, {
        host,
        path,
        size,
        name,
        type: ext === "mkv" ? "video/x-matroska" : "video/" + ext,
      });
      setTimeout(() => {
        tickets.delete(token);
        clean(jobDir);
      }, 600000).unref();
      dir = undefined;
      send({
        stage: "Ready",
        name,
        total: size,
        height: result.height,
        url: "/local/video/" + token,
      });
      res.end();
    } catch {
      if (!res.headersSent)
        fail(500, "Local media helper failed. Check setup and link.");
      else {
        send({ error: "Could not prepare the download. Check local setup." });
        res.end();
      }
    } finally {
      clearInterval(watch);
      running = false;
      if (dir) await clean(dir);
    }
  });
}
