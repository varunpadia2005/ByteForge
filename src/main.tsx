const Recorder = lazy(() => import("./Recorder"));
import { MonitorDot } from "lucide-react";
const AudioStudio = lazy(() => import("./AudioStudio"));
const Timeline = lazy(() => import("./Timeline"));
import { useSession } from "./session";
import Workflows, { outputName } from "./Workflows";
const Scanner = lazy(() => import("./Scanner"));
const PdfStudio = lazy(() => import("./PdfStudio"));
import { lazy, Suspense } from "react";
const Studio = lazy(() =>
  import("./Studio").then((m) => ({ default: m.Studio })),
);
const Videos = lazy(() => import("./Videos"));
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  ArrowRightLeft,
  Minimize2,
  Maximize2,
  AudioLines,
  ScanLine,
  ClipboardCheck,
  Settings2,
  PanelLeft,
  Plus,
  X,
  Sun,
  Moon,
  Download,
  FolderOpen,
  HardDrive,
  FileImage,
  FileText,
  Film,
  Music,
  ShieldCheck,
  RotateCcw,
  Zap,
  Check,
  Terminal,
  SlidersHorizontal,
  Link2,
  Keyboard,
  Save,
  Trash2,
  ListFilter,
  WandSparkles,
} from "lucide-react";
import {
  defaults,
  documents,
  inspect,
  bytes,
  command,
  processFile,
  makePDF,
  images,
  audio,
  video,
  type Source,
  type Options,
} from "./engine";
import { Stack, Compare, Wave, PageViewer } from "./widgets";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/space-grotesk/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "./style.css";
import "./motion.css";

type Result = {
  blob: Blob;
  url: string;
  name: string;
  pass: boolean;
  info: string;
};
type Row = Source & { originalFile?: File; result?: Result; error?: string };
const nav = [
  ["Workspace", Layers],
  ["Convert", ArrowRightLeft],
  ["Compress", Minimize2],
  ["Expand", Maximize2],
  ["Videos", Film],
  ["Media Lab", AudioLines],
  ["File Doctor", ScanLine],
  ["Portal Mode", ClipboardCheck],
] as const;
const icons: Record<string, typeof Layers> = {
  image: FileImage,
  pdf: FileText,
  audio: Music,
  video: Film,
};
function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function App() {
  const [quiet, reduce] = useState(localStorage.motion === "off");
  const [recording, lock] = useState(false);
  const [rows, setRows] = useState<Row[]>([]),
    [index, select] = useState(0),
    [tool, setTool] = useState("Workspace");
  const [o, set] = useState(defaults),
    [busy, work] = useState(""),
    [drag, hover] = useState(false),
    [modal, show] = useState(""),
    [logs, log] = useState<string[]>(["Workspace initialized"]),
    [light, theme] = useState(localStorage.theme !== "dark"),
    [small, collapse] = useState(false),
    [msg, say] = useState(""),
    [queued, queue] = useState(false);
  const [elapsed, tick] = useState(0),
    [mediaProgress, report] = useState<number>();
  useEffect(() => {
    tick(0);
    if (!busy) return;
    const start = Date.now();
    const id = setInterval(
      () => tick(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(id);
  }, [busy]);
  const session = useSession(rows, o, index, tool, (items, draft) => {
    setRows(items);
    set({ ...defaults, ...draft.settings });
    select(Math.min(draft.index, Math.max(0, items.length - 1)));
    setTool(draft.tool);
  });
  const input = useRef<HTMLInputElement>(null),
    bar = useRef<HTMLInputElement>(null);
  const active = rows[index],
    result = active?.result,
    media = ["audio", "video"].includes(active?.kind),
    pdf = active?.kind === "pdf";
  const formats = media
    ? active.kind === "audio"
      ? audio
      : video
    : pdf
      ? documents
      : images;
  function outputFor(r?: Source) {
    const choices =
      r?.kind === "pdf"
        ? documents
        : r?.kind === "video"
          ? video
          : r?.kind === "audio"
            ? audio
            : images;
    if (choices.includes(o.format)) return o.format;
    if (tool === "Convert" && r?.type === choices[0])
      return r.kind === "video" ? "WebM" : choices[1];
    return choices[0];
  }
  const format = outputFor(active);
  const [original, toggleOriginal] = useState(false);
  const [live, setLive] = useState(true);
  const portal = tool === "Portal Mode";
  const done = rows.filter((x) => x.result);
  function note(s: string) {
    say(s);
    log((l) =>
      [new Date().toLocaleTimeString() + "  " + s, ...l].slice(0, 100),
    );
  }
  function reset(list: Row[]) {
    return list.map((r) => {
      if (r.result) URL.revokeObjectURL(r.result.url);
      return { ...r, result: undefined, error: undefined };
    });
  }
  function patch(p: Partial<Options>) {
    if (busy) return;
    set({ ...defaults, ...o, ...p });
    toggleOriginal(false);
    setRows(reset(rows));
    say("");
  }
  async function replaceActive(blob?: Blob) {
    if (!active) return;
    const originalFile = active.originalFile || active.file;
    const file = blob
      ? new File(
          [blob],
          originalFile.name.replace(/\.[^.]+$/, "") +
            "-edited." +
            (pdf ? "pdf" : "png"),
          { type: blob.type },
        )
      : originalFile;
    const edited = await inspect(file);
    if (edited.issue) {
      URL.revokeObjectURL(edited.url);
      note(edited.issue);
      return;
    }
    URL.revokeObjectURL(active.url);
    reset([active]);
    setRows(
      rows.map((item, i) =>
        i === index
          ? { ...edited, originalFile: blob ? originalFile : undefined }
          : item,
      ),
    );
    show("");
    if (pdf) set({ ...o, pages: "", rotate: 0 });
    note(blob ? "Edits applied. Transform to export." : "Original restored");
  }
  function navigate(name: string) {
    setTool(name);
    if (name === "Compress")
      patch({
        ...defaults,
        q: 72,
        target: true,
        shrink: true,
        flatten: true,
        dpi: 110,
        video: 900,
        rate: 96,
      });
    if (name === "Expand")
      patch({
        ...defaults,
        q: 100,
        target: true,
        limit: Math.ceil(((active?.file.size || 256000) * 1.5) / 1024),
        mode: "Exact",
      });
    if (name === "Portal Mode")
      patch({
        ...defaults,
        w: 600,
        h: 600,
        target: true,
        mode: "Between",
        limit: 50,
        fit: "Crop",
      });
    if (name === "Convert") patch(defaults);
    if (name === "Workspace" && tool === "Compress") patch(defaults);
    if (name === "Media Lab") {
      patch(defaults);
      const i = rows.findIndex((r) => ["audio", "video"].includes(r.kind));
      if (i >= 0) select(i);
    }
  }
  async function add(files: File[], fromEditor = false) {
    if (
      !files.length ||
      busy ||
      modal.endsWith("Studio") ||
      modal === "OCR Scanner" ||
      (!fromEditor &&
        ["Audio editor", "Video timeline", "Recorder"].includes(modal))
    )
      return;
    work("Inspecting…");
    try {
      const list: Row[] = [];
      for (const f of files) list.push(await inspect(f));
      setRows([...rows, ...list]);
      select(rows.length);
      note("Added " + list.length + " file(s)");
    } catch {
      note("Could not read file");
    } finally {
      work("");
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (modal) {
        if (e.key === "Escape" && !recording) show("");
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "k") {
          e.preventDefault();
          bar.current?.focus();
        }
        if (e.key === "o") {
          e.preventDefault();
          input.current?.click();
        }
        if (e.key === "Enter") {
          e.preventDefault();
          document.getElementById("forge")?.click();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, recording]);
  useEffect(() => {
    if (
      modal ||
      !live ||
      !active ||
      active.issue ||
      busy ||
      rows.length !== 1 ||
      tool !== "Compress" ||
      !["image", "pdf"].includes(active.kind) ||
      active.file.size > 12000000 ||
      active.result ||
      active.error
    )
      return;
    const timer = setTimeout(() => void run(), 750);
    return () => clearTimeout(timer);
  }, [live, active?.url, o, tool, rows.length, busy, modal]);
  useEffect(() => {
    if (queued && !busy) {
      queue(false);
      void run();
    }
  }, [queued, busy]);
  async function run() {
    toggleOriginal(false);
    const list: Row[] = reset(rows);
    setRows(list);
    let count = 0;
    for (const [i, r] of list.entries()) {
      work("Processing " + (i + 1) + " / " + list.length);
      try {
        if (portal && r.kind !== "image")
          throw Error("Portal Mode accepts images only");
        const f = outputFor(r);
        report(undefined);
        const blob = await processFile(
          r,
          { ...defaults, ...o, format: f },
          report,
        );
        let info = blob.type === "application/zip" ? "Page images" : f,
          pass = true;
        if (blob.type.startsWith("image/") && f !== "GIF") {
          const img = await createImageBitmap(blob);
          info = img.width + " × " + img.height + " px";
          pass =
            r.kind === "pdf" ||
            ((!o.w || img.width === o.w) && (!o.h || img.height === o.h));
          img.close();
        }
        if (o.target && r.kind === "image") {
          const cap = Math.round(o.limit * 1024);
          pass =
            pass &&
            blob.size <= cap &&
            (o.mode === "Under" ||
              blob.size >=
                (o.mode === "Exact" ? cap : Math.round(o.min * 1024)));
        }
        if (r.kind === "pdf" && f === "PDF" && o.flatten && o.pdfKB > 0)
          pass = pass && blob.size <= o.pdfKB * 1024;
        if (
          r.kind === "video" &&
          o.mediaMB > 0 &&
          ["MP4", "WebM", "MOV", "MKV", "AVI"].includes(f)
        )
          pass = pass && blob.size <= o.mediaMB * 1048576;
        if (tool === "Compress" && blob.size >= r.file.size) pass = false;
        const name =
          outputName(r.file.name, o.pattern, i) +
          "." +
          (blob.type === "application/zip"
            ? "zip"
            : f === "Frame"
              ? "png"
              : f.toLowerCase());
        r.result = { blob, name, url: URL.createObjectURL(blob), pass, info };
        if (pass) count++;
        note(
          name +
            " · " +
            blob.size +
            " bytes" +
            (pass ? "" : " · Target missed"),
        );
      } catch (e) {
        r.error = String(e);
        note(r.file.name + " · " + e);
      }
      setRows([...list]);
    }
    work("");
    report(undefined);
    note(count + " of " + list.length + " processed within settings");
  }
  async function bundle(merge = false) {
    work("Packaging…");
    try {
      if (merge) {
        download(
          await makePDF(done.map((r) => r.result!.blob)),
          "ByteForge.pdf",
        );
      } else {
        const { default: Zip } = await import("jszip");
        const z = new Zip();
        done.forEach(({ result: r }, i) =>
          z.file(i + 1 + "-" + r!.name, r!.blob),
        );
        download(await z.generateAsync({ type: "blob" }), "ByteForge.zip");
      }
    } catch (e) {
      note(String(e));
    } finally {
      work("");
    }
  }
  function field(key: keyof Options, label: string, placeholder = "0") {
    return (
      <label>
        {label}
        <input
          type="number"
          min="0"
          placeholder={placeholder}
          step="any"
          value={(o[key] as number) || ""}
          onChange={(e) => patch({ [key]: +e.target.value })}
        />
      </label>
    );
  }
  useEffect(() => {
    function paste(e: ClipboardEvent) {
      if (e.clipboardData?.files.length) add(Array.from(e.clipboardData.files));
    }
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });
  const upload = () => input.current?.click();
  if (session.loading)
    return (
      <div className={light ? "app light" : "app"}>
        <header>Restoring local workspace…</header>
      </div>
    );
  return (
    <div
      className={
        "app " +
        (light ? "light " : "") +
        (small ? "small " : "") +
        (quiet ? "quiet " : "") +
        (drag ? "drag" : "")
      }
      onDragOver={(e) => {
        e.preventDefault();
        hover(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) hover(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        hover(false);
        add(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        hidden
        multiple
        type="file"
        ref={input}
        disabled={!!busy}
        onChange={(e) => {
          add(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      <header>
        <strong>
          <img alt="" src={light ? "/mark-light.svg" : "/mark.svg"} />
          BYTEFORGE<span>.</span>
        </strong>
        <form
          className="cmd"
          onSubmit={(e) => {
            e.preventDefault();
            const p = command(bar.current!.value);
            if (
              !Object.keys(p).length ||
              (p.format && !formats.includes(p.format))
            ) {
              note("Try " + formats.join(", "));
              return;
            }
            patch(p);
            note("Image settings applied");
            bar.current!.value = "";
          }}
        >
          <WandSparkles />
          <input
            ref={bar}
            placeholder="Describe a transformation…"
            aria-label="Magic command"
          />
          <kbd>Ctrl K</kbd>
        </form>
        <div className="row">
          <button
            className="themeSwitch"
            title={light ? "Switch to dark mode" : "Switch to light mode"}
            aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
            onClick={() => {
              localStorage.theme = light ? "dark" : "light";
              theme(!light);
            }}
          >
            {light ? <Moon /> : <Sun />}
            <span>{light ? "Dark mode" : "Light mode"}</span>
          </button>
          <button title="Settings" onClick={() => show("Settings")}>
            <Settings2 />
          </button>
        </div>
      </header>
      <nav>
        <div className="eyebrow">
          Workstation{" "}
          <button title="Collapse sidebar" onClick={() => collapse(!small)}>
            <PanelLeft />
          </button>
        </div>
        {nav.map(([name, Icon], i) => (
          <div key={name}>
            {i === 1 && <div className="eyebrow">Tools</div>}
            <button
              title={name}
              disabled={!!busy}
              className={tool === name ? "current" : ""}
              onClick={() =>
                name === "Videos" ? show("Videos") : navigate(name)
              }
            >
              <Icon />
              <span>{name}</span>
            </button>
          </div>
        ))}
        <div className="bottom">
          <button onClick={() => show("Workflows")} title="Workflows">
            <Save />
            <span>Workflows</span>
          </button>
          <button title="Shortcuts" onClick={() => show("Shortcuts")}>
            <Keyboard />
            <span>Shortcuts</span>
          </button>
        </div>
      </nav>
      <main>
        <div className="line">
          <h1 key={tool}>{tool}</h1>
          <div className="row">
            <button
              title="Record"
              className="outline"
              disabled={!!busy}
              onClick={() => show("Recorder")}
            >
              <MonitorDot /> Record
            </button>
            <button
              className="outline"
              disabled={!!busy}
              onClick={() => show("Import link")}
            >
              <Link2 /> Video & links
            </button>
          </div>
        </div>
        <section className="stage">
          {!active ? (
            <div
              className="drop"
              onClick={upload}
              onPointerMove={(e) => {
                if (
                  quiet ||
                  e.pointerType !== "mouse" ||
                  window.matchMedia("(prefers-reduced-motion: reduce)").matches
                )
                  return;
                const r = e.currentTarget.getBoundingClientRect(),
                  x = e.clientX - r.left,
                  y = e.clientY - r.top;
                const s = e.currentTarget.style;
                s.setProperty("--px", x + "px");
                s.setProperty("--py", y + "px");
                s.setProperty("--tilt-x", (x / r.width - 0.5) * 22 + "deg");
                s.setProperty("--tilt-y", (0.5 - y / r.height) * 17 + "deg");
              }}
            >
              <Stack />
              <h2>
                {drag
                  ? "Release to import"
                  : tool === "Media Lab"
                    ? "Drop audio or video here"
                    : "Drop files here"}
              </h2>
              <p>
                or paste from clipboard with <kbd>Ctrl V</kbd>
              </p>
              <button className="primary">
                <FolderOpen /> Browse files
              </button>
              <div className="types">
                {["Images", "PDF", "Video", "Audio"].map((x, i) => {
                  const I = [FileImage, FileText, Film, Music][i];
                  return (
                    <span key={x}>
                      <I />
                      {x}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              <div className="line">
                <b>{active.file.name}</b>
                {active.kind === "audio" && (
                  <button
                    className="outline"
                    disabled={!!busy}
                    onClick={() => show("Audio editor")}
                  >
                    Edit audio
                  </button>
                )}
                {active.kind === "video" && active.type !== "GIF" && (
                  <button
                    className="outline"
                    disabled={!!busy}
                    onClick={() => show("Video timeline")}
                  >
                    Edit video
                  </button>
                )}
                {!active.issue && (pdf || active.kind === "image") && (
                  <button
                    disabled={!!busy}
                    className="outline"
                    onClick={() => show("OCR Scanner")}
                  >
                    OCR
                  </button>
                )}
                {!active.issue && active.kind === "image" && (
                  <button
                    disabled={!!busy}
                    className="outline"
                    onClick={() => show("Image Studio")}
                  >
                    Edit image
                  </button>
                )}
                {pdf && !active.issue && (
                  <button
                    className="outline"
                    disabled={!!busy}
                    onClick={() => show("PDF Studio")}
                  >
                    Edit PDF
                  </button>
                )}
                {active.originalFile && (
                  <button
                    disabled={!!busy}
                    title="Restore original"
                    onClick={() => replaceActive()}
                  >
                    <RotateCcw />
                  </button>
                )}
                <code>{bytes(active.file.size)}</code>
              </div>
              <div className="preview" key={active.url}>
                {active.issue ? (
                  <p>{active.issue}</p>
                ) : tool === "File Doctor" ? (
                  <div className="doctor">
                    <ScanLine />
                    <h2>{active.type} signature</h2>
                    <p>
                      {active.file.size} bytes ·{" "}
                      {active.w
                        ? active.w + " × " + active.h
                        : " " + active.kind}
                    </p>
                    <p>
                      {active.file.type} · Modified{" "}
                      {new Date(active.file.lastModified).toLocaleDateString()}
                    </p>
                    <p>
                      {active.mismatch
                        ? "⚠ Extension mismatch"
                        : "✓ Extension matches"}
                    </p>
                  </div>
                ) : active.kind === "image" &&
                  result?.blob.type.startsWith("image/") ? (
                  <Compare src={active.url} url={result.url} />
                ) : active.kind === "image" ? (
                  <img src={active.url} />
                ) : result &&
                  !original &&
                  result.blob.type.startsWith("video/") ? (
                  <video controls src={result.url} />
                ) : result &&
                  !original &&
                  result.blob.type.startsWith("audio/") ? (
                  <audio controls src={result.url} />
                ) : result &&
                  !original &&
                  result.blob.type.startsWith("image/") ? (
                  <img alt="Output preview" src={result.url} />
                ) : result &&
                  !original &&
                  result.blob.type === "application/pdf" ? (
                  <PageViewer key={result.url} file={result.blob} />
                ) : active.type === "GIF" ? (
                  <img alt="Animation" src={active.url} />
                ) : active.kind === "video" ? (
                  <video controls src={active.url} />
                ) : active.kind === "audio" ? (
                  <Wave src={active} />
                ) : (
                  <PageViewer key={active.url} file={active.file} />
                )}
              </div>
              {result &&
                (pdf || media) &&
                /^(image|video|audio)\/|^application\/pdf/.test(
                  result.blob.type,
                ) && (
                  <button onClick={() => toggleOriginal(!original)}>
                    {original
                      ? "Showing original · View output"
                      : "Showing output · View original"}
                  </button>
                )}
              {active.mismatch && (
                <small>
                  ⚠ File extension differs from {active.type} signature
                </small>
              )}
              {active.error && <small>{active.error}</small>}
              {result && (
                <div className="line result">
                  <div>
                    <b>{result.name}</b>
                    <div>
                      {result.info} · {bytes(result.blob.size)} (
                      {Math.round(
                        (result.blob.size / active.file.size - 1) * 100,
                      )}
                      %)
                    </div>
                    <small className={result.pass ? "good" : ""}>
                      {result.pass
                        ? portal && active.kind === "image"
                          ? "✓ Ready for configured requirements"
                          : "✓ Processed"
                        : tool === "Compress" &&
                            result.blob.size >= active.file.size
                          ? "No reduction · lower quality or resolution"
                          : "Outside target · adjust size or dimensions"}
                    </small>
                  </div>
                  <button
                    className="primary"
                    onClick={() => download(result.blob, result.name)}
                  >
                    <Download />
                    Download
                  </button>
                </div>
              )}
            </>
          )}
        </section>
        <div className="queue">
          <div className="line">
            <h3>
              <Layers /> File queue <code>{rows.length}</code>
            </h3>
            <div className="row">
              {rows.length > 0 && (
                <button
                  disabled={!!busy}
                  title="Clear queue"
                  onClick={() => {
                    reset(rows);
                    rows.forEach((r) => URL.revokeObjectURL(r.url));
                    setRows([]);
                    select(0);
                  }}
                >
                  <Trash2 />
                </button>
              )}
              <button disabled={!!busy} onClick={upload}>
                <Plus />
                Add files
              </button>
            </div>
          </div>
          {!rows.length && (
            <div className="empty">
              <ListFilter /> No files in queue
            </div>
          )}
          {rows.map((r, i) => {
            const Icon = icons[r.kind] || HardDrive;
            return (
              <div
                className={"line entry " + (i === index ? "selected" : "")}
                key={r.url}
              >
                <button onClick={() => select(i)}>
                  <Icon />
                  <b>{r.file.name}</b>
                </button>
                <code>
                  {r.error || r.issue
                    ? "Error"
                    : r.result
                      ? r.result.pass
                        ? "✓ " + bytes(r.result.blob.size)
                        : "Missed"
                      : bytes(r.file.size)}
                </code>
                <button
                  title="Remove"
                  disabled={!!busy}
                  onClick={() => {
                    reset([r]);
                    URL.revokeObjectURL(r.url);
                    setRows(rows.filter((x) => x !== r));
                    select(0);
                  }}
                >
                  <X />
                </button>
              </div>
            );
          })}
          {done.length > 1 && (
            <div className="row">
              <button disabled={!!busy} onClick={() => bundle()}>
                <Download /> ZIP ({done.length})
              </button>
              {done.every((r) => r.result?.blob.type === "application/pdf") && (
                <button disabled={!!busy} onClick={() => bundle(true)}>
                  Merge PDF
                </button>
              )}
            </div>
          )}
        </div>
      </main>

      <aside>
        <div className="line">
          <h3>
            <SlidersHorizontal />
            Output settings
          </h3>
          <button title="Reset" onClick={() => patch(defaults)}>
            <RotateCcw />
          </button>
        </div>
        <fieldset disabled={!!busy}>
          {portal && (
            <>
              <label>
                Example requirements
                <select
                  value=""
                  onChange={(e) =>
                    patch(
                      e.target.value === "photo"
                        ? {
                            ...defaults,
                            w: 600,
                            h: 600,
                            target: true,
                            mode: "Between",
                            limit: 50,
                            fit: "Crop",
                          }
                        : {
                            ...defaults,
                            w: 400,
                            h: 150,
                            limit: 30,
                            target: true,
                          },
                    )
                  }
                >
                  <option disabled value="">
                    Custom / choose template
                  </option>
                  <option value="photo">Exam photo</option>
                  <option value="sig">Signature</option>
                </select>
              </label>
              <small>
                Check the portal’s current rules. Image inputs only.
              </small>
            </>
          )}
          <label>
            Output format
            <select
              value={format}
              onChange={(e) =>
                patch({
                  format: e.target.value,
                  flatten: tool === "Compress" && e.target.value === "PDF",
                })
              }
            >
              {formats.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          {tool === "Compress" && !media && (
            <label>
              <input
                type="checkbox"
                checked={live}
                onChange={() => setLive(!live)}
              />{" "}
              Auto-preview one file up to 12 MB
            </label>
          )}
          {pdf ? (
            <>
              <label>
                Pages
                <input
                  type="text"
                  value={o.pages}
                  placeholder="All pages or 1, 3-5"
                  onChange={(e) => patch({ pages: e.target.value })}
                />
              </label>
              <label>
                Rotate clockwise
                <select
                  value={o.rotate}
                  onChange={(e) => patch({ rotate: +e.target.value })}
                >
                  {[0, 90, 180, 270].map((d) => (
                    <option key={d} value={d}>
                      {d}°
                    </option>
                  ))}
                </select>
              </label>
              {format === "PDF" && (
                <label>
                  <input
                    type="checkbox"
                    checked={o.flatten}
                    onChange={() => patch({ flatten: !o.flatten })}
                  />{" "}
                  Compress to image-based PDF
                </label>
              )}
              {format === "PDF" &&
                o.flatten &&
                field("pdfKB", "Target KB", "Auto")}
              {["TXT", "DOCX"].includes(format) ? (
                <p>
                  Selectable text only. For scans, choose OCR by the file name.
                  Formatting and images are omitted.
                </p>
              ) : format !== "PDF" || o.flatten ? (
                <>
                  <label>
                    Resolution
                    <select
                      value={o.dpi}
                      onChange={(e) => patch({ dpi: +e.target.value })}
                    >
                      {[72, 96, 110, 144, 200, 300].map((x) => (
                        <option key={x} value={x}>
                          {x} DPI
                        </option>
                      ))}
                    </select>
                  </label>
                  {format !== "PNG" && (
                    <label>
                      Quality · {o.q}%
                      <input
                        aria-label="Quality"
                        type="range"
                        min="5"
                        value={o.q}
                        style={{
                          background:
                            "linear-gradient(to right,var(--lime) " +
                            o.q +
                            "%,var(--border) 0)",
                        }}
                        onChange={(e) => patch({ q: +e.target.value })}
                      />
                    </label>
                  )}
                  <p>
                    {format === "PDF"
                      ? "Flattens text and forms. Keep the original for search and editing."
                      : format === "PPTX"
                        ? "One image per slide."
                        : "One image per page. Multiple pages download as ZIP."}
                  </p>
                </>
              ) : (
                <p>
                  Extract, reorder or rotate pages. Forms, links and signatures
                  may be lost.
                </p>
              )}
            </>
          ) : (
            <>
              {!media && format !== "PNG" && (
                <label>
                  <div className="line">
                    Quality<code>{o.q}%</code>
                  </div>
                  <input
                    aria-label="Quality"
                    type="range"
                    min="1"
                    value={o.q}
                    style={{
                      background:
                        "linear-gradient(to right,var(--lime) " +
                        o.q +
                        "%,var(--border) 0)",
                    }}
                    onChange={(e) => patch({ q: +e.target.value })}
                  />
                </label>
              )}
              {(!media ||
                (active.kind === "video" && !audio.includes(format))) && (
                <>
                  <hr />
                  <h4>
                    Dimensions <code>PX</code>
                  </h4>
                  <div className="fields">
                    {field("w", "Width", String(active?.w || "Auto"))}
                    <X />
                    {field("h", "Height", String(active?.h || "Auto"))}
                  </div>
                </>
              )}
              {!media && !!o.w && !!o.h && (
                <label>
                  Fit
                  <select
                    value={o.fit}
                    onChange={(e) => patch({ fit: e.target.value })}
                  >
                    <option>Crop</option>
                    <option>Contain</option>
                    <option>Stretch</option>
                  </select>
                </label>
              )}
              {media ? (
                <>
                  <hr />
                  <h4>Trim · seconds</h4>
                  <div className="fields">
                    {field("start", "Start")}
                    {field("end", "End", "Full")}
                  </div>
                  {["MP4", "WebM", "MOV", "MKV", "AVI"].includes(format) && (
                    <>
                      {field("mediaMB", "Target MB", "Auto")}
                      {!o.mediaMB && field("video", "Video kbps")}
                    </>
                  )}
                  {!["Frame", "GIF", "WAV", "FLAC"].includes(format) &&
                    field("rate", "Audio kbps")}
                  {audio.includes(format) && (
                    <label>
                      <input
                        type="checkbox"
                        checked={o.mono}
                        onChange={() => patch({ mono: !o.mono })}
                      />{" "}
                      Mono
                    </label>
                  )}
                  <p>
                    Video targets use duration and bitrate. Results are checked
                    after encoding. Use small clips.
                  </p>
                </>
              ) : (
                <>
                  <hr />
                  <h4>
                    Target size
                    <button
                      className={"toggle " + (o.target ? "on" : "")}
                      role="switch"
                      aria-label="Target size"
                      aria-checked={o.target}
                      onClick={() => patch({ target: !o.target })}
                    >
                      <i />
                    </button>
                  </h4>
                  {!o.w && !o.h && (
                    <label>
                      <input
                        type="checkbox"
                        checked={o.shrink}
                        onChange={() => patch({ shrink: !o.shrink })}
                      />{" "}
                      Allow smaller dimensions to compress
                    </label>
                  )}
                  {o.target ? (
                    <>
                      <div className="tabs">
                        {["Under", "Between", "Exact"].map((x) => (
                          <button
                            key={x}
                            className={o.mode === x ? "active" : ""}
                            onClick={() => patch({ mode: x })}
                          >
                            {x}
                          </button>
                        ))}
                      </div>
                      <div className="fields">
                        <div
                          className="dial"
                          title="Drag to set KB"
                          onPointerDown={(e) =>
                            e.currentTarget.setPointerCapture(e.pointerId)
                          }
                          onPointerMove={(e) => {
                            if (e.buttons) {
                              const rect =
                                e.currentTarget.getBoundingClientRect();
                              patch({
                                limit: Math.max(
                                  1,
                                  Math.round(
                                    (1024 *
                                      (Math.atan2(
                                        rect.x + rect.width / 2 - e.clientX,
                                        e.clientY - rect.y - rect.height / 2,
                                      ) +
                                        Math.PI)) /
                                      (2 * Math.PI),
                                  ),
                                ),
                              });
                            }
                          }}
                          style={{
                            background:
                              "conic-gradient(from 180deg,var(--lime) " +
                              Math.min((o.limit / 1024) * 360, 360) +
                              "deg,var(--border) 0)",
                          }}
                        >
                          <i>KB</i>
                        </div>
                        {o.mode === "Between" && field("min", "Min KB")}
                        {field(
                          "limit",
                          o.mode === "Exact" ? "Exact KB" : "Max KB",
                        )}
                      </div>
                      <p>
                        Quality auto-adjusts. Only JPG and PNG support padding.
                        Padding adds bytes without improving detail and may be
                        rejected.
                      </p>
                    </>
                  ) : (
                    <p>Set a file size limit or exact target.</p>
                  )}
                  <hr />
                  <h4>Pipeline</h4>
                  <div className="pipeline">
                    {[
                      o.w || o.h ? "Resize" : "Original dimensions",
                      format,
                      o.target ? o.mode + " " + o.limit + " KB" : "",
                      "Strip EXIF",
                    ]
                      .filter(Boolean)
                      .map((x) => (
                        <span key={x}>{x}</span>
                      ))}
                  </div>
                  {portal && result && (
                    <p>
                      ✓ {result.blob.type}
                      <br />
                      {result.info && "✓ " + result.info}
                      <br />
                      {result.pass ? "✓" : "⚠"} {result.blob.size} bytes
                      <br />
                      {result.pass ? "Requirements met" : "Check target"}
                    </p>
                  )}
                </>
              )}
            </>
          )}
          {rows.length > 1 && (
            <p>
              Settings apply to all compatible files. Other inputs default to
              JPG, PDF, MP3 or MP4.
            </p>
          )}
        </fieldset>
        <div className="action">
          {busy ? (
            <div role="status" className="downloadStatus">
              <div className="line">
                {mediaProgress == null
                  ? "Working…"
                  : "Encoding · " + mediaProgress + "%"}
                <code>{elapsed}s</code>
              </div>
              <progress
                aria-label="Task progress"
                value={mediaProgress}
                max="100"
              />
            </div>
          ) : (
            msg && <small>{msg}</small>
          )}
          <button
            id="forge"
            disabled={
              !!busy ||
              (rows.length > 0 &&
                rows.every((r) => r.issue || (portal && r.kind !== "image")))
            }
            className="primary"
            onClick={active ? run : upload}
          >
            {busy ? (
              <span className="meter" aria-hidden>
                <i />
                <i />
                <i />
                <i />
              </span>
            ) : (
              <Zap />
            )}
            {busy || (rows.length > 1 ? "Transform all" : "Transform")}
          </button>
        </div>
      </aside>
      <footer>
        <span>
          <i /> {session.enabled ? session.status : "Local processing"}
        </span>
        <span>
          <ShieldCheck />
          Files stay on device
        </span>
        <button onClick={() => show("Processing log")}>
          <Terminal />
          Processing log
        </button>
      </footer>
      {modal && (
        <div
          className="overlay"
          onClick={() => !recording && modal !== "Recorder" && show("")}
        >
          <article
            className={
              modal.endsWith("Studio") ||
              modal === "OCR Scanner" ||
              modal === "Workflows" ||
              modal === "Audio editor" ||
              modal === "Video timeline" ||
              modal === "Videos" ||
              modal === "Import link"
                ? "editor"
                : ""
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="line">
              <h3>{modal === "Import link" ? "Videos" : modal}</h3>
              <button
                title="Close dialog"
                disabled={recording}
                onClick={() => show("")}
              >
                <X />
              </button>
            </div>
            {modal === "Recorder" ? (
              <Suspense fallback="Opening recorder…">
                <Recorder
                  lock={lock}
                  download={download}
                  save={async (file, edit) => {
                    setTool("Workspace");
                    patch(defaults);
                    await add([file], true);
                    show(
                      edit
                        ? file.type.startsWith("audio")
                          ? "Audio editor"
                          : "Video timeline"
                        : "",
                    );
                  }}
                />
              </Suspense>
            ) : modal === "Audio editor" && active ? (
              <Suspense fallback="Opening editor…">
                <AudioStudio
                  src={active}
                  download={download}
                  save={(file) => {
                    show("");
                    void add([file], true);
                  }}
                />
              </Suspense>
            ) : modal === "Video timeline" && active ? (
              <Suspense fallback="Opening timeline…">
                <Timeline
                  src={active}
                  download={download}
                  save={(file) => {
                    show("");
                    void add([file], true);
                  }}
                />
              </Suspense>
            ) : modal === "OCR Scanner" && active ? (
              <Suspense fallback="Loading scanner…">
                <Scanner src={active} download={download} />
              </Suspense>
            ) : modal === "PDF Studio" && active ? (
              <Suspense fallback="Loading editor…">
                <PdfStudio file={active.file} apply={replaceActive} />
              </Suspense>
            ) : modal === "Image Studio" && active ? (
              <Suspense fallback="Loading editor…">
                <Studio file={active.file} apply={replaceActive} />
              </Suspense>
            ) : modal === "Processing log" ? (
              logs.map((l, i) => <p key={i}>{l}</p>)
            ) : modal === "Settings" ? (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={quiet}
                    onChange={(e) => {
                      reduce(e.target.checked);
                      localStorage.motion = e.target.checked ? "off" : "on";
                    }}
                  />{" "}
                  Reduce animations
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={session.enabled}
                    onChange={(e) => session.toggle(e.target.checked)}
                  />{" "}
                  Remember this session
                </label>
                <p>
                  Save queued files, originals, applied edits and settings in
                  this browser. Open editor drafts and exports are excluded.
                  Turn off to delete the saved copy. Avoid on shared devices.
                </p>
                {session.status && <p role="status">{session.status}</p>}
                {!session.enabled && session.status.includes("failed") && (
                  <button onClick={() => session.toggle(false)}>
                    Delete stored session
                  </button>
                )}
                <button
                  onClick={() => {
                    theme(!light);
                    localStorage.theme = light ? "dark" : "light";
                  }}
                >
                  {light ? <Moon /> : <Sun />}
                  Switch to {light ? "dark" : "light"} theme
                </button>
                <button onClick={() => show("Workflows")}>
                  <Save />
                  Manage workflow
                </button>
                <p>
                  1 KB = 1024 bytes. Leave one dimension blank to preserve
                  proportions. JPEG and PDF use white for transparency.
                </p>
              </>
            ) : modal === "Workflows" ? (
              <Workflows
                current={{ ...o, format }}
                count={busy ? 0 : rows.length}
                apply={(settings, run) => {
                  if (busy) return;
                  setTool("Workspace");
                  patch(settings);
                  show("");
                  queue(run);
                }}
              />
            ) : modal === "Shortcuts" ? (
              <p>
                Ctrl K · Magic command
                <br />
                Ctrl O · Open files
                <br />
                Ctrl V · Paste files
                <br />
                Ctrl Enter · Transform
                <br />
                <br />
                Try “JPG 600x600 between 20 and 50 KB”
              </p>
            ) : (
              <Suspense fallback="Opening videos…">
                <Videos
                  initial={modal === "Videos" ? "shorts" : "download"}
                  rows={rows}
                  active={active}
                  add={add}
                  close={() => show("")}
                  download={download}
                />
              </Suspense>
            )}
          </article>
        </div>
      )}
    </div>
  );
}
import { Analytics } from "@vercel/analytics/react";
createRoot(document.getElementById("root")!).render(
  <>
    <App />
    {import.meta.env.PROD && <Analytics />}
  </>,
);
