import { useState, useEffect, useRef } from "react";
import { bytes } from "./engine";
import { progress, type Update } from "./progress";
function youtubeId(u: URL) {
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
  const [, path, key] = u.pathname.split("/");
  const id =
    host === "youtu.be"
      ? path
      : host === "youtube.com"
        ? path === "watch"
          ? u.searchParams.get("v")
          : ["shorts", "embed", "live"].includes(path)
            ? key
            : null
        : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
export function Links({
  add,
  close,
  purpose,
  open,
}: {
  add: (files: File[]) => Promise<void>;
  close: () => void;
  purpose: "shorts" | "edit" | "download";
  open: (file: File, mode: "shorts" | "edit") => Promise<void>;
}) {
  const [direct, mode] = useState(false),
    [status, set] = useState(""),
    [job, start] = useState<AbortController>();
  const [info, update] = useState<Update>(),
    [seconds, tick] = useState(0);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const url = info?.url;
    return () => {
      if (url?.startsWith("blob:"))
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    };
  }, [info?.url]);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!job) return;
    const since = Date.now();
    const timer = setInterval(
      () => tick(Math.floor((Date.now() - since) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [job]);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return (
    <>
      <div className="tabs">
        <button
          disabled={!!job}
          className={!direct ? "active" : ""}
          onClick={() => mode(false)}
        >
          Video link
        </button>
        <button
          disabled={!!job}
          className={direct ? "active" : ""}
          onClick={() => mode(true)}
        >
          Direct file
        </button>
      </div>
      {!job && (
        <p>
          {direct
            ? "Use an HTTPS file link that permits browser access. The remote host receives your request."
            : !local
              ? "Public YouTube videos up to 30 minutes and 128 MiB. ByteForge sends the video ID to its cloud downloader. YouTube may restrict some requests."
              : "YouTube, Vimeo, TikTok, Instagram, Facebook, Dailymotion, Reddit, Twitch and X. Availability varies. Requests come from this computer."}
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (active.current) return;
          const fields = new FormData(e.currentTarget);
          const u = new URL(String(fields.get("url")));
          if (u.protocol !== "https:") {
            set("Use an HTTPS link");
            return;
          }
          const hosted = !direct && !local;
          const id = hosted ? youtubeId(u) : null;
          if (hosted && !id) {
            update(undefined);
            set("Paste a public YouTube video or Shorts link.");
            return;
          }
          const controller = new AbortController();
          const deadline = hosted
            ? setTimeout(() => controller.abort("timeout"), 245000)
            : undefined;
          active.current = controller;
          update(undefined);
          tick(0);
          start(controller);
          set(
            direct
              ? "Fetching file…"
              : hosted
                ? "Connecting to YouTube…"
                : "Waiting for local downloader…",
          );
          try {
            let res = await fetch(
              direct ? u : hosted ? "/api/video" : "/local/video",
              direct
                ? {
                    credentials: "omit",
                    referrerPolicy: "no-referrer",
                    signal: controller.signal,
                  }
                : {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      "X-ByteForge": hosted ? "web" : "local",
                    },
                    body: JSON.stringify({
                      ...(hosted ? { id } : { url: u.href }),
                      height: Number(fields.get("height")),
                      authorized: fields.has("authorized"),
                    }),
                    signal: controller.signal,
                  },
            );
            if (!res.ok)
              throw Error(
                direct
                  ? "File is unavailable"
                  : hosted
                    ? res.status === 429
                      ? "Downloader busy. Retry shortly."
                      : "Cloud downloader unavailable. Please retry."
                    : (await res.text()).slice(0, 220),
              );
            if (res.headers.get("content-type")?.includes("text/html"))
              throw Error(
                "This is a page. Use a supported video link or a direct file.",
              );
            let filename = "";
            if (!direct) {
              const ready = await progress(res, (event) => {
                update(event);
                set(event.stage);
              });
              filename = ready.name;
              if (fields.get("action") === "download") {
                const a = document.createElement("a");
                a.href = ready.url;
                a.download = ready.name;
                document.body.append(a);
                a.click();
                a.remove();
                set("Ready · Check browser downloads");
                return;
              }
              set("Opening in ByteForge…");
              res = await fetch(ready.url, { signal: controller.signal });
              if (!res.ok) throw Error("File expired. Please retry.");
            }
            const blob = await res.blob();
            const name =
              filename ||
              decodeURIComponent(
                res.headers.get("X-Filename") ||
                  u.pathname.split("/").pop() ||
                  "remote",
              ).replace(/[\\/:*?"<>|]/g, "_");
            const action = fields.get("action");
            if (action === "shorts" || action === "edit") {
              await open(new File([blob], name, { type: blob.type }), action);
              return;
            }
            if (action === "download") {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = name;
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 60000);
            } else await add([new File([blob], name, { type: blob.type })]);
            close();
          } catch (e) {
            update(undefined);
            set(
              controller.signal.aborted
                ? controller.signal.reason === "timeout"
                  ? "The cloud download timed out. Try a shorter video."
                  : "Cancelled"
                : e instanceof TypeError
                  ? "Network error or browser access blocked."
                  : e instanceof Error
                    ? e.message
                    : String(e),
            );
          } finally {
            clearTimeout(deadline);
            active.current = null;
            start(undefined);
          }
        }}
      >
        <input
          disabled={!!job}
          type="url"
          name="url"
          required
          placeholder={direct ? "https://…/video.mp4" : "Paste a video link…"}
        />
        {!direct && (
          <>
            <label>
              Quality with audio
              <select disabled={!!job} name="height">
                {[0, 2160, 1080, 720, 480].map((h) => (
                  <option key={h} value={h}>
                    {h ? "Up to " + h + "p" : "Best available"}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ margin: "14px 0" }}>
              <input
                disabled={!!job}
                required
                type="checkbox"
                name="authorized"
              />{" "}
              I own this video or have permission to download it.
            </label>
          </>
        )}
        <label>
          Destination
          <select
            key={String(direct)}
            disabled={!!job}
            name="action"
            defaultValue={purpose}
          >
            <option value="download">Download original streams</option>
            <option value="shorts">Make shorts</option>
            <option value="edit">Edit video</option>
            <option value="import">Open in ByteForge</option>
          </select>
        </label>
        <br />
        {job ? (
          <button
            key="cancel"
            type="button"
            onClick={(e) => {
              e.preventDefault();
              job.abort();
            }}
          >
            Cancel
          </button>
        ) : (
          <button key="start" className="primary" type="submit">
            {direct ? "Get file" : "Get video + audio"}
          </button>
        )}
        <div className="downloadStatus" role="status" aria-live="polite">
          {status && (
            <div className="line">
              <b>{status}</b>
              <code>{seconds}s</code>
            </div>
          )}
          {job && seconds > 15 && !info?.received && (
            <p>Still waiting for the host. You can cancel at any time.</p>
          )}
          {job && (
            <progress
              aria-label="Download progress"
              max={info?.total || 1}
              value={
                info?.total && info.received != null ? info.received : undefined
              }
            />
          )}
          {info && (
            <p>
              {info.height ? info.height + "p · " : ""}
              {info.received != null ? bytes(info.received) + " / " : ""}
              {info.total ? bytes(info.total) : ""}
              {info.received != null && info.total
                ? " · " +
                  Math.min(
                    100,
                    Math.round((info.received / info.total) * 100),
                  ) +
                  "%"
                : ""}
              {info.speed ? " · " + bytes(Math.round(info.speed)) + "/s" : ""}
              {info.eta ? " · " + Math.ceil(info.eta) + "s left" : ""}
            </p>
          )}
          {!job && info?.url && (
            <a href={info.url} download={info.name}>
              Save again{" "}
              {local ? "within 10 minutes" : "while this window is open"} ·{" "}
              {info.name}
            </a>
          )}
        </div>
      </form>
      {!job && (
        <p>
          For your own videos,{" "}
          <a href="https://studio.youtube.com" target="_blank" rel="noreferrer">
            YouTube Studio
          </a>{" "}
          → Content → video menu → Download.
        </p>
      )}
    </>
  );
}
