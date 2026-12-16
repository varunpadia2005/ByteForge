import { useState } from "react";
export function Links({
  add,
  close,
}: {
  add: (files: File[]) => Promise<void>;
  close: () => void;
}) {
  const [direct, mode] = useState(false),
    [status, set] = useState(""),
    [job, start] = useState<AbortController>();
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
      <p>
        {direct
          ? "Use an HTTPS file link that permits browser access. The remote host receives your request."
          : "YouTube, Vimeo, TikTok, Instagram, Facebook, Dailymotion, Reddit, Twitch and X. Availability varies. Requests come from this computer."}
      </p>
      {!local && !direct ? (
        <p>
          Video links require the local app. Use Direct file here or import a
          creator download.
        </p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const u = new URL(String(fields.get("url")));
            if (u.protocol !== "https:") {
              set("Use an HTTPS link");
              return;
            }
            const controller = new AbortController();
            start(controller);
            set(
              direct
                ? "Fetching file…"
                : "Finding video and audio, then merging…",
            );
            try {
              const res = await fetch(
                direct ? u : "/local/video",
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
                        "X-ByteForge": "local",
                      },
                      body: JSON.stringify({
                        url: u.href,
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
                    : (await res.text()).slice(0, 220),
                );
              if (res.headers.get("content-type")?.includes("text/html"))
                throw Error(
                  "This is a page. Use a supported video link or a direct file.",
                );
              const blob = await res.blob();
              const name = decodeURIComponent(
                res.headers.get("X-Filename") ||
                  u.pathname.split("/").pop() ||
                  "remote",
              ).replace(/[\\/:*?"<>|]/g, "_");
              if (fields.get("action") === "download") {
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = name;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 60000);
              } else await add([new File([blob], name, { type: blob.type })]);
              close();
            } catch (e) {
              set(
                controller.signal.aborted
                  ? "Cancelled"
                  : e instanceof TypeError
                    ? "Network error or browser access blocked."
                    : String(e),
              );
            } finally {
              start(undefined);
            }
          }}
        >
          <input
            type="url"
            name="url"
            required
            placeholder={direct ? "https://…/video.mp4" : "Paste a video link…"}
          />
          {!direct && (
            <>
              <label>
                Quality with audio
                <select name="height">
                  {[0, 2160, 1080, 720, 480].map((h) => (
                    <option key={h} value={h}>
                      {h ? "Up to " + h + "p" : "Best available"}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ margin: "14px 0" }}>
                <input required type="checkbox" name="authorized" /> I own this
                video or have permission to download it.
              </label>
            </>
          )}
          <label>
            Destination
            <select name="action" defaultValue={direct ? "import" : "download"}>
              <option value="download">Download original streams</option>
              <option value="import">Open in ByteForge</option>
            </select>
          </label>
          <br />
          {job ? (
            <button type="button" onClick={() => job.abort()}>
              Cancel
            </button>
          ) : (
            <button className="primary">
              {direct ? "Get file" : "Get video + audio"}
            </button>
          )}
          <p role="status">{status}</p>
        </form>
      )}
      <p>
        For your own videos,{" "}
        <a href="https://studio.youtube.com" target="_blank" rel="noreferrer">
          YouTube Studio
        </a>{" "}
        → Content → video menu → Download.
      </p>
    </>
  );
}
