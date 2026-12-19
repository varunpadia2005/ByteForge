import { useEffect, useRef, useState } from "react";
import {
  Scissors,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Plus,
  Download,
} from "lucide-react";
import { inspect, bytes, type Source } from "./engine";
import { loadClip, lengthOf, movie, type Clip, type Frame } from "./cut";
import { useHistory } from "./Studio";
import "./timeline.css";
import Publish from "./Publish";

export type EditorProps = {
  src: Source;
  selection?: Clip;
  initialFrame?: Frame;
  save: (f: File) => void;
  download: (f: File, name: string) => void;
};
export default function Timeline(props: EditorProps) {
  const [clip, init] = useState<Clip | undefined>(props.selection),
    [error, fail] = useState("");
  useEffect(() => {
    if (props.selection) return;
    loadClip(props.src)
      .then(init)
      .catch((e) => fail(String(e)));
  }, [props.src, props.selection]);
  return clip ? (
    <Sequence {...props} first={clip} />
  ) : (
    <p>{error || "Reading clip…"}</p>
  );
}
function Sequence({
  first,
  download,
  save,
  initialFrame,
}: EditorProps & { first: Clip }) {
  const [frame, format] = useState<Frame>(initialFrame ?? "original");
  const hist = useHistory([first]),
    clips = hist.value;
  const [index, select] = useState(0),
    [cursor, seek] = useState(0),
    [music, track] = useState<Source>(),
    [mix, blend] = useState(30);
  const [status, note] = useState(""),
    [busy, work] = useState(false),
    [output, result] = useState<{ url: string; file: File }>();
  const player = useRef<HTMLVideoElement>(null),
    urls = useRef<string[]>([]),
    controller = useRef<AbortController | null>(null);
  const i = Math.min(index, clips.length - 1),
    c = clips[i],
    total = clips.reduce((sum, clip) => sum + lengthOf(clip), 0);
  const valid = clips.every(
    (x) => x.start >= 0 && x.end <= x.duration + 0.001 && lengthOf(x) >= 0.05,
  );
  useEffect(
    () => () => {
      controller.current?.abort();
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );
  useEffect(() => {
    result(undefined);
    note("");
  }, [clips, music, mix]);
  useEffect(() => {
    if (output) return;
    seek(c.start);
    if (player.current) {
      player.current.pause();
      player.current.currentTime = c.start;
    }
  }, [i, c.start, c.source, output]);
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url);
    },
    [output],
  );
  function patch(p: Partial<Clip>) {
    hist.push(clips.map((x, j) => (j === i ? { ...x, ...p } : x)));
  }
  function move(to: number) {
    const next = clips.slice();
    next.splice(i, 1);
    next.splice(to, 0, c);
    hist.push(next);
    select(to);
  }
  function split() {
    hist.push([
      ...clips.slice(0, i),
      { ...c, end: cursor },
      { ...c, start: cursor },
      ...clips.slice(i + 1),
    ]);
    select(i + 1);
  }
  async function add(file: File, song = false) {
    work(true);
    note("Reading " + file.name);
    try {
      const src = await inspect(file);
      urls.current.push(src.url);
      if (song) {
        if (src.kind !== "audio") throw Error("Choose an audio file");
        track(src);
      } else {
        if (src.kind !== "video") throw Error("Choose a video file");
        const clip = await loadClip(src);
        hist.push([...clips, clip]);
        select(clips.length);
      }
      note("");
    } catch (e) {
      note(String(e));
    } finally {
      work(false);
    }
  }
  async function render() {
    const ac = new AbortController();
    controller.current = ac;
    player.current?.pause();
    work(true);
    try {
      const file = await movie(clips, music, mix, ac.signal, note, frame);
      result({ file, url: URL.createObjectURL(file) });
      note("Ready · " + bytes(file.size));
    } catch (e) {
      note(ac.signal.aborted ? "Cancelled" : String(e));
    } finally {
      controller.current = null;
      work(false);
    }
  }
  const pct = (v: number) => (100 * v) / c.duration + "%";
  return (
    <div className="timeline">
      <div className="line">
        <code>
          {output ? "Rendered mix" : "Source clip " + (i + 1)} ·{" "}
          {total.toFixed(2)} s total
        </code>
        {output ? (
          <button onClick={() => result(undefined)}>Back to edit</button>
        ) : (
          <div className="row" inert={busy}>
            {hist.buttons}
          </div>
        )}
      </div>
      <div className="monitor" data-frame={output ? "original" : frame}>
        <video
          key={output?.url || c.source.url}
          controls
          playsInline
          ref={player}
          src={output?.url || c.source.url}
          onPlay={(e) => {
            const el = e.currentTarget;
            if (
              !output &&
              (el.currentTime < c.start || el.currentTime >= c.end)
            )
              el.currentTime = c.start;
          }}
          onTimeUpdate={(e) => {
            if (output) return;
            const el = e.currentTarget;
            seek(el.currentTime);
            if (el.currentTime >= c.end) el.pause();
          }}
        />
        {!output && c.caption && <span>{c.caption}</span>}
      </div>
      {!output && (
        <div className="cutControls" inert={busy}>
          <div className="scrub">
            <div
              style={{
                left: pct(c.start),
                width: pct(Math.max(0, lengthOf(c))),
              }}
            />
            <input
              aria-label="Playhead"
              type="range"
              min="0"
              max={c.duration}
              step=".01"
              value={cursor}
              onChange={(e) => {
                const t = +e.target.value;
                seek(t);
                player.current!.currentTime = t;
              }}
            />
          </div>
          <div className="editbar">
            <select
              aria-label="Frame format"
              value={frame}
              onChange={(e) => format(e.target.value as Frame)}
            >
              <option value="original">Original frame</option>
              <option value="landscape">16:9 · Landscape fit</option>
              <option value="portrait">9:16 · Centre crop</option>
              <option value="fit">9:16 · Fit full video</option>
              <option value="square">1:1 · Square crop</option>
            </select>
            <code>{cursor.toFixed(2)} s</code>
            <button
              disabled={cursor - c.start < 0.05 || c.end - cursor < 0.05}
              onClick={split}
            >
              <Scissors />
              Split
            </button>
            <button
              title="Move clip earlier"
              disabled={!i}
              onClick={() => move(i - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              title="Move clip later"
              disabled={i === clips.length - 1}
              onClick={() => move(i + 1)}
            >
              <ChevronRight />
            </button>
            <button
              title="Delete clip"
              disabled={clips.length === 1}
              onClick={() => {
                hist.push(clips.filter((_, j) => j !== i));
                select(Math.max(0, i - 1));
              }}
            >
              <Trash2 />
            </button>
            <label className="pick">
              <Plus />
              Add clip
              <input
                type="file"
                accept="video/*"
                onChange={(e) => {
                  if (e.target.files?.[0]) add(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <label className="pick">
              <Plus />
              Music
              <input
                type="file"
                accept="audio/*"
                onChange={(e) => {
                  if (e.target.files?.[0]) add(e.target.files[0], true);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <div className="track">
            {clips.map((x, j) => (
              <button
                key={j}
                className={j === i ? "current" : ""}
                style={{ flexGrow: Math.max(0.1, lengthOf(x)) }}
                onClick={() => select(j)}
              >
                <b>
                  {j + 1} · {x.source.file.name}
                </b>
                {lengthOf(x).toFixed(2)}s
              </button>
            ))}
          </div>
          <div className="cutFields">
            {(["start", "end", "volume"] as const).map((k) => (
              <label key={k}>
                {k === "volume"
                  ? "Clip volume %"
                  : k === "start"
                    ? "Start (s)"
                    : "End (s)"}
                <input
                  type="number"
                  min="0"
                  step=".01"
                  max={k === "volume" ? 200 : c.duration}
                  value={c[k]}
                  onChange={(e) =>
                    patch({
                      [k]: Math.max(
                        0,
                        Math.min(
                          k === "volume" ? 200 : c.duration,
                          +e.target.value,
                        ),
                      ),
                    })
                  }
                />
              </label>
            ))}
            <label>
              Subtitle for this clip
              <input
                type="text"
                placeholder="Optional caption"
                maxLength={140}
                value={c.caption}
                onChange={(e) => patch({ caption: e.target.value })}
              />
            </label>
          </div>
          {music && (
            <div className="editbar">
              <b>{music.file.name}</b>
              <label>
                Music {mix}%
                <input
                  aria-label="Music level"
                  type="range"
                  value={mix}
                  onChange={(e) => blend(+e.target.value)}
                />
              </label>
              <button onClick={() => track(undefined)}>Remove music</button>
            </div>
          )}
          <p>
            {valid
              ? "Render to preview all clips with music and burned-in subtitles."
              : "Each clip needs at least 0.05 seconds. Check start and end."}
          </p>
        </div>
      )}
      <div className="editbar">
        <p role="status">{status}</p>
        {busy ? (
          controller.current && (
            <button onClick={() => controller.current?.abort()}>
              Cancel render
            </button>
          )
        ) : output ? (
          <>
            <button onClick={() => save(output.file)}>Add to queue</button>
            <button
              className="primary"
              onClick={() => download(output.file, output.file.name)}
            >
              <Download />
              Download MP4
            </button>
          </>
        ) : (
          <button disabled={!valid} className="primary" onClick={render}>
            Render timeline
          </button>
        )}
      </div>
      {output && <Publish url={output.url} clips={clips} seconds={total} />}
    </div>
  );
}
