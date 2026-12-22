import { useState, useEffect, useRef } from "react";
import { bytes } from "./engine";
import { progress, type Update } from "./progress";
function mediaType(blob: Blob, name: string) {
  if (blob.type && blob.type !== "application/octet-stream") return blob.type;
  const types: Record<string, string> = {
    mp4: "video/mp4",
    m4v: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    mkv: "video/x-matroska",
    avi: "video/x-msvideo",
  };
  const extension = name.split(".").pop()?.toLowerCase() || "";
  return Object.hasOwn(types, extension) ? types[extension] : blob.type;
}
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
function saveOriginal(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}
export function Links({
  add,
  close,
  purpose,
  open,
  remember,
}: {
  add: (files: File[]) => Promise<void>;
  close: () => void;
  purpose: "shorts" | "edit" | "download";
  open: (file: File, mode: "shorts" | "edit") => Promise<void>;
  remember: (file: File | undefined) => void;
}) {
  const [direct, mode] = useState(false),
    [status, set] = useState(""),
    [job, start] = useState<AbortController>();
  const [info, update] = useState<Update>(),
    [seconds, tick] = useState(0);
  const active = useRef<AbortController | null>(null);
  const [restricted, restrict] = useState(false);
  function switchSource(value: boolean) {
    mode(value);
    restrict(false);
    set("");
    update(undefined);
  }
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
          onClick={() => switchSource(false)}
        >
          Video link
        </button>
        <button
          disabled={!!job}
          className={direct ? "active" : ""}
          onClick={() => switchSource(true)}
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
          restrict(false);
          const deadline = hosted
            ? setTimeout(() => controller.abort("timeout"), 245000)
            : undefined;
          active.current = controller;
          remember(undefined);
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
              direct
                ? u
                : hosted
                  ? import.meta.env.VITE_VIDEO_API || "/api/video"
                  : "/local/video",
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
              if (ready.media) remember(ready.media);
              if (fields.get("action") === "download") {
                saveOriginal(ready.url, ready.name);
                set("Ready · Check browser downloads");
                return;
              }
              set("Opening in ByteForge…");
              if (ready.media) {
                const dest = fields.get("action");
                if (dest === "shorts" || dest === "edit") {
                  saveOriginal(ready.url, ready.name);
                  await open(ready.media, dest);
                } else {
                  await add([ready.media]);
                  close();
                }
                return;
              }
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
            const file = new File([blob], name, {
              type: mediaType(blob, name),
            });
            if (action === "shorts" || action === "edit") {
              const url = URL.createObjectURL(file);
              saveOriginal(url, name);
              setTimeout(() => URL.revokeObjectURL(url), 60000);
              remember(file);
              await open(file, action);
              return;
            }
            if (action === "download") {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(file);
              a.download = name;
              a.click();
              if (file.type.startsWith("video/")) {
                remember(file);
                update({
                  stage: "Ready",
                  name,
                  url: a.href,
                  total: file.size,
                  received: file.size,
                });
                set("Ready · Check browser downloads");
                return;
              }
              setTimeout(() => URL.revokeObjectURL(a.href), 60000);
            } else await add([file]);
            close();
          } catch (e) {
            update(undefined);
            restrict(hosted && !controller.signal.aborted);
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
          key={String(direct)}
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
              I own this video or have permission to download it. The link may be sent to VidFetch for processing.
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
            <option value="shorts">Download then make a clip</option>
            <option value="edit">Download then edit full video</option>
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
              {info.formats ? info.formats + " · " : ""}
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
              {info.url.startsWith("blob:")
                ? "while this window is open"
                : "within 10 minutes"}{" "}
              · {info.name}
            </a>
          )}
        </div>
      </form>
      {restricted && !job && (
        <div className="recentVideo">
          <b>Continue with a video you own</b>
          <p>
            Use the original or your YouTube Studio download. Editing stays in
            this browser.
          </p>
          <label className="pick">
            Choose file for shorts
            <input
              aria-label="Choose file for shorts"
              type="file"
              accept="video/*,.mkv"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void open(file, "shorts");
                event.target.value = "";
              }}
            />
          </label>
          <button type="button" onClick={() => switchSource(true)}>
            Use a direct video URL
          </button>
        </div>
      )}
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
