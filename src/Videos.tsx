import { useState, useRef, useEffect, useMemo } from "react";
import {
  Download,
  Clapperboard,
  Film,
  Upload,
  ArrowLeft,
  Scissors,
  Play,
} from "lucide-react";
import { inspect, type Source } from "./engine";
import { Links } from "./Links";
import Timeline, { type EditorProps } from "./Timeline";
import { loadClip, type Clip, type Frame } from "./cut";
import { scan, highlights, type Sample } from "./highlights";
import "./studio.css";
import "./videos.css";

const modes = [
  ["download", "Download", Download],
  ["shorts", "Make shorts", Clapperboard],
  ["edit", "Video editor", Film],
] as const;
type Mode = (typeof modes)[number][0];
type Props = {
  initial: Mode;
  rows: Source[];
  active?: Source;
  add: (files: File[]) => Promise<void>;
  close: () => void;
  download: EditorProps["download"];
};
export default function Videos({
  initial,
  rows,
  active,
  add,
  close,
  download,
}: Props) {
  const [mode, change] = useState<Mode>(initial);
  const [clip, setClip] = useState<Clip>();
  const [recent, remember] = useState<File>();
  const [error, fail] = useState("");
  const [working, busy] = useState(false);
  const owned = useRef<string | undefined>(undefined);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
      if (owned.current) URL.revokeObjectURL(owned.current);
    },
    [],
  );
  const videos = rows
    .filter((r) => r.kind === "video" && r.type !== "GIF")
    .sort((a, b) => (a === active ? -1 : b === active ? 1 : 0));
  const [selected, choose] = useState("");
  const source = videos.find((v) => v.url === selected) ?? videos[0];
  function reset() {
    if (owned.current) URL.revokeObjectURL(owned.current);
    owned.current = undefined;
    setClip(undefined);
    fail("");
  }
  async function open(input: File | Source, target: Mode) {
    busy(true);
    fail("");
    const own = input instanceof File;
    let src: Source | undefined;
    try {
      src = own ? await inspect(input) : input;
      if (src.kind !== "video" || src.type === "GIF")
        throw Error("Choose a video file such as MP4 or WebM.");
      const c = await loadClip(src);
      if (!alive.current) {
        if (own) URL.revokeObjectURL(src.url);
        return;
      }
      if (own) owned.current = src.url;
      setClip(c);
      change(target);
    } catch (e) {
      if (own && src) URL.revokeObjectURL(src.url);
      fail(e instanceof Error ? e.message : "Could not open the video.");
    } finally {
      busy(false);
    }
  }
  const save = (file: File) => {
    void add([file]);
    close();
  };
  if (clip)
    return (
      <div className="videoSpace">
        <div className="editbar">
          <button onClick={reset}>
            <ArrowLeft />
            Change video
          </button>
          <b>{clip.source.file.name}</b>
        </div>
        {mode === "shorts" ? (
          <Shorts clip={clip} download={download} save={save} />
        ) : (
          <Timeline src={clip.source} download={download} save={save} />
        )}
      </div>
    );
  return (
    <div className="videoSpace">
      <div className="videoModes">
        {modes.map(([key, label, Icon]) => (
          <button
            key={key}
            aria-pressed={mode === key}
            disabled={working}
            onClick={() => {
              fail("");
              change(key);
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      {recent && (
        <div className="recentVideo">
          <b>{recent.name}</b>
          <div className="editbar">
            <button
              className="primary"
              disabled={working}
              onClick={() => open(recent, "shorts")}
            >
              <Scissors />
              Make shorts from download
            </button>
            <button disabled={working} onClick={() => open(recent, "edit")}>
              Edit download
            </button>
            <button disabled={working} onClick={() => remember(undefined)}>
              Dismiss
            </button>
          </div>
        </div>
      )}
      <div className={mode === "download" ? "vidDownload" : "vidSources"}>
        {mode !== "download" && (
          <div className="vidUpload">
            <div>
              <h3>
                {mode === "shorts"
                  ? "Find your best moments"
                  : "Start a timeline"}
              </h3>
              <p>
                {mode === "shorts"
                  ? "Compare moments and frame your clip for landscape, portrait or the original aspect ratio."
                  : "Trim, split and combine clips. Add captions or a soundtrack before export."}
              </p>
            </div>
            <label className="pick">
              <Upload />
              Choose video
              <input
                type="file"
                accept="video/*,.mkv"
                disabled={working}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void open(f, mode);
                  e.target.value = "";
                }}
              />
            </label>
            {source && (
              <>
                <label>
                  From the queue
                  <select
                    value={source.url}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {videos.map((v) => (
                      <option key={v.url} value={v.url}>
                        {v.file.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button disabled={working} onClick={() => open(source, mode)}>
                  Use selected video
                </button>
              </>
            )}
          </div>
        )}
        <div className="vidLink" inert={working}>
          <Links
            key={mode}
            purpose={mode}
            remember={remember}
            open={open}
            add={add}
            close={close}
          />
        </div>
      </div>
      {working && <progress aria-label="Reading video" />}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
const bands = [
  ["Under 1 min", 1, 59, 30],
  ["1–2½ min", 60, 150, 90],
  ["2½–4 min", 150, 240, 180],
] as const;
function time(seconds: number) {
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}
function Shorts({
  clip,
  save,
  download,
}: {
  clip: Clip;
  save: EditorProps["save"];
  download: EditorProps["download"];
}) {
  const duration = clip.duration;
  const [band, range] = useState(0);
  const shortLength = Math.min(
    30,
    Math.floor(duration / 2) || Math.min(1, duration),
  );
  const [length, size] = useState(shortLength);
  const [sort, order] = useState("Trend potential");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [percent, update] = useState(0);
  const [error, fail] = useState("");
  const [manual, from] = useState<number>();
  const [editing, edit] = useState(false);
  const [frame, chooseFrame] = useState<Frame>();
  const player = useRef<HTMLVideoElement>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    controller.current = ac;
    scan(clip, ac.signal, update)
      .then(setSamples)
      .catch((e) =>
        fail(
          ac.signal.aborted
            ? "Scan stopped. You can still pick a time."
            : e.message,
        ),
      );
    return () => ac.abort();
  }, [clip]);
  const picks = useMemo(
    () => highlights(duration, length, samples, sort),
    [samples, duration, length, sort],
  );
  const start = Math.max(
    0,
    Math.min(duration - length, manual ?? picks[0].start),
  );
  const end = Math.min(duration, start + length);
  const max = Math.min(bands[band][2], Math.floor(duration));
  useEffect(() => {
    if (player.current) {
      player.current.pause();
      player.current.currentTime = start;
    }
  }, [start, length, editing]);
  if (editing)
    return (
      <>
        <div className="editbar">
          <button onClick={() => edit(false)}>
            <ArrowLeft />
            Back to moments
          </button>
          <code>
            Selected {time(start)} – {time(end)}
          </code>
        </div>
        <Timeline
          src={clip.source}
          selection={{ ...clip, start, end }}
          initialFrame={frame}
          save={save}
          download={download}
        />
      </>
    );
  return (
    <div className="momentGrid">
      <div className="momentPreview">
        <div className="monitor" data-frame={frame ?? "original"}>
          <video
            ref={player}
            controls
            playsInline
            src={clip.source.url}
            onPlay={(e) => {
              const v = e.currentTarget;
              if (v.currentTime < start || v.currentTime >= end)
                v.currentTime = start;
            }}
            onTimeUpdate={(e) => {
              if (e.currentTarget.currentTime >= end) e.currentTarget.pause();
            }}
          />
        </div>
        <div className="line">
          <code>
            {time(start)} – {time(end)}
          </code>
          <button
            onClick={() => {
              const v = player.current!;
              v.currentTime = start;
              void v.play();
            }}
          >
            <Play />
            Preview cut
          </button>
        </div>
        <label>Clip length · {length.toFixed(length < 1 ? 2 : 0)} s</label>
        <div className="videoModes">
          {bands.map(([label, min, , preset], i) => (
            <button
              key={label}
              disabled={i > 0 && duration < min}
              aria-pressed={band === i}
              onClick={() => {
                range(i);
                size(
                  i === 0
                    ? shortLength
                    : Math.min(preset, Math.floor(duration)),
                );
                from(undefined);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {max > bands[band][1] && (
          <input
            type="range"
            aria-label="Clip length"
            min={bands[band][1]}
            max={max}
            value={length}
            onChange={(e) => {
              size(+e.target.value);
              from(undefined);
            }}
          />
        )}
        <label>
          Start time · {start.toFixed(1)} s
          <input
            type="range"
            aria-label="Clip start"
            min={0}
            max={duration - length}
            step={0.1}
            value={start}
            disabled={duration <= length}
            onChange={(e) => from(+e.target.value)}
          />
        </label>
        <b>How should your clip look?</b>
        <div className="videoModes">
          {(
            [
              ["landscape", "Landscape 16:9"],
              ["portrait", "Portrait 9:16"],
              ["original", "Original"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              aria-pressed={frame === key}
              onClick={() => chooseFrame(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          className="primary"
          disabled={!frame}
          onClick={() => edit(true)}
        >
          <Scissors />
          Edit this clip
        </button>
      </div>
      <div className="moments">
        <label>
          Sort moments by
          <select
            aria-label="Sort moments by"
            value={sort}
            onChange={(e) => {
              order(e.target.value);
              from(undefined);
            }}
          >
            {[
              "Trend potential",
              "Strong opening",
              "Most motion",
              "Time order",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <p>
          Trend potential ranks visual activity with extra weight on the
          opening. It uses sampled frames only. Social trends and views are
          unknown.
        </p>
        {!samples.length && !error ? (
          <>
            <label>
              Scanning scenes · {percent}%<progress max={100} value={percent} />
            </label>
            <button onClick={() => controller.current?.abort()}>
              Stop scan
            </button>
          </>
        ) : (
          <>
            {error && <p>{error}</p>}
            {picks.map((pick, i) => (
              <button
                className="moment"
                key={pick.start}
                aria-pressed={Math.abs(start - pick.start) < 0.01}
                onClick={() => from(pick.start)}
              >
                {pick.thumb && <img src={pick.thumb} alt="" />}
                <span>
                  <b>
                    {time(pick.start)} – {time(pick.start + length)}
                  </b>
                  <small>
                    {!samples.length || pick.motion < 1
                      ? "Steady scene"
                      : pick.opening > pick.motion * 1.2
                        ? "Active opening"
                        : "Scene activity"}
                  </small>
                </span>
                <code>#{i + 1}</code>
              </button>
            ))}
            {picks.length === 1 && (
              <p>Choose a shorter duration to compare more moments.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
