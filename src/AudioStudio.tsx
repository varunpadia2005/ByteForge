import { useState, useRef, useMemo, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Download,
} from "lucide-react";
import { useHistory } from "./Studio";
import { readTake, mix, type Take } from "./sound";
import type { EditorProps } from "./Timeline";
import "./timeline.css";
export default function AudioStudio(props: EditorProps) {
  const [first, init] = useState<Take>(),
    [error, fail] = useState("");
  useEffect(() => {
    readTake(props.src.file)
      .then(init)
      .catch(() =>
        fail("This browser cannot decode this audio. Convert it to WAV first."),
      );
  }, [props.src]);
  return first ? (
    <Mixer {...props} first={first} />
  ) : (
    <p>{error || "Decoding audio…"}</p>
  );
}
function Mixer({ first, save, download }: EditorProps & { first: Take }) {
  const hist = useHistory([first]),
    takes = hist.value;
  const [index, select] = useState(0),
    [mono, channel] = useState(false),
    [normalize, level] = useState(false),
    [status, note] = useState(""),
    [busy, wait] = useState(false);
  const [out, preview] = useState<{ file: File; url: string }>();
  const [position, seek] = useState(0),
    audio = useRef<HTMLAudioElement>(null);
  const i = Math.min(index, takes.length - 1),
    t = takes[i],
    duration = t.buffer.duration,
    total = takes.reduce((sum, x) => sum + x.end - x.start, 0);
  const url = useMemo(() => URL.createObjectURL(t.file), [t.file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  useEffect(
    () => () => {
      if (out) URL.revokeObjectURL(out.url);
    },
    [out],
  );
  useEffect(() => {
    seek(0);
    if (audio.current) audio.current.currentTime = 0;
  }, [i, url, out]);
  const valid = takes.every(
    (x) =>
      x.end - x.start >= 0.01 && x.start >= 0 && x.end <= x.buffer.duration,
  );
  const bars = useMemo(() => {
    const data = t.buffer.getChannelData(0),
      step = Math.ceil(data.length / 180);
    return Array.from({ length: 180 }, (_, n) => {
      let peak = 0;
      for (let j = n * step; j < Math.min(data.length, (n + 1) * step); j++)
        peak = Math.max(peak, Math.abs(data[j]));
      return peak;
    });
  }, [t.buffer]);
  function patch(change: Partial<Take>) {
    hist.push(takes.map((x, j) => (j === i ? { ...x, ...change } : x)));
  }
  function move(to: number) {
    const list = takes.slice();
    list.splice(i, 1);
    list.splice(to, 0, t);
    hist.push(list);
    select(to);
  }
  async function append(file: File) {
    wait(true);
    note("Decoding…");
    try {
      const item = await readTake(file);
      hist.push([...takes, item]);
      select(takes.length);
      note("");
    } catch {
      note("Cannot read this audio file.");
    } finally {
      wait(false);
    }
  }
  function render() {
    try {
      const { file, clipping } = mix(takes, normalize, mono);
      preview({ file, url: URL.createObjectURL(file) });
      note(
        clipping
          ? "Peak clipping detected. Reduce gain or normalize."
          : "48 kHz · 16-bit WAV",
      );
    } catch (e) {
      note(String(e));
    }
  }
  return (
    <div className="timeline">
      <div className="line">
        <code>
          {out ? "Final mix" : "Source " + (i + 1)} · {total.toFixed(2)} s total
        </code>
        {out ? (
          <button
            onClick={() => {
              preview(undefined);
              note("");
            }}
          >
            Back to edit
          </button>
        ) : (
          <div className="row" inert={busy}>
            {hist.buttons}
          </div>
        )}
      </div>
      {!out && (
        <div className="wave soundwave">
          {bars.map((v, n) => (
            <i
              key={n}
              style={{
                height: Math.max(2, Math.sqrt(v) * 100) + "%",
                opacity:
                  (n / 180) * duration < t.start || (n / 180) * duration > t.end
                    ? 0.2
                    : 1,
              }}
            />
          ))}
          <span style={{ left: (position / duration) * 100 + "%" }} />
          <input
            aria-label="Audio playhead"
            type="range"
            min="0"
            max={duration}
            step=".01"
            value={position}
            onChange={(e) => {
              seek(+e.target.value);
              audio.current!.currentTime = +e.target.value;
            }}
          />
        </div>
      )}
      <audio
        key={out?.url || url}
        ref={audio}
        src={out?.url || url}
        controls
        onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
      />
      {!out && (
        <div className="cutControls" inert={busy}>
          <div className="editbar">
            <button onClick={() => patch({ start: position })}>
              Set start
            </button>
            <button onClick={() => patch({ end: position })}>Set end</button>
            <button
              title="Move audio earlier"
              disabled={!i}
              onClick={() => move(i - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              title="Move audio later"
              disabled={i === takes.length - 1}
              onClick={() => move(i + 1)}
            >
              <ChevronRight />
            </button>
            <button
              title="Delete audio"
              disabled={takes.length === 1}
              onClick={() => {
                hist.push(takes.filter((_, j) => i !== j));
                select(0);
              }}
            >
              <Trash2 />
            </button>
            <label className="pick">
              <Plus />
              Append audio
              <input
                type="file"
                accept="audio/*"
                onChange={(e) => {
                  if (e.target.files?.[0]) append(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <div className="track">
            {takes.map((x, j) => (
              <button
                key={j}
                className={j === i ? "current" : ""}
                onClick={() => select(j)}
                style={{ flexGrow: Math.max(0.01, x.end - x.start) }}
              >
                <b>
                  {j + 1} · {x.name}
                </b>
                {(x.end - x.start).toFixed(2)} s
              </button>
            ))}
          </div>
          <div className="cutFields">
            {(["start", "end", "fadeIn", "fadeOut"] as const).map((k, j) => (
              <label key={k}>
                {["Start (s)", "End (s)", "Fade in (s)", "Fade out (s)"][j]}
                <input
                  type="number"
                  min="0"
                  step=".01"
                  max={duration}
                  value={t[k]}
                  onChange={(e) =>
                    patch({
                      [k]: Math.max(0, Math.min(duration, +e.target.value)),
                    })
                  }
                />
              </label>
            ))}
          </div>
          <div className="editbar">
            <label>
              Gain · {t.gain}%
              <input
                aria-label="Gain"
                type="range"
                min="0"
                max="250"
                value={t.gain}
                onChange={(e) => patch({ gain: +e.target.value })}
              />
            </label>
            <label>
              Noise gate
              <select
                aria-label="Noise gate"
                value={t.gate}
                onChange={(e) => patch({ gate: +e.target.value })}
              >
                <option value={0}>Off</option>
                {[-55, -40, -25, -15].map((db) => (
                  <option key={db} value={db}>
                    {db} dB
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={normalize}
                onChange={() => level(!normalize)}
              />{" "}
              Normalize
            </label>
            <label>
              <input
                type="checkbox"
                checked={mono}
                onChange={() => channel(!mono)}
              />{" "}
              Mono
            </label>
          </div>
          <p>
            {valid
              ? "The gate quiets low-level sound between louder passages. Preview the mix to hear edits."
              : "Set each end after its start."}
          </p>
        </div>
      )}
      <div className="editbar">
        <p role="status">{status}</p>
        {out ? (
          <>
            <button onClick={() => save(out.file)}>Add to queue</button>
            <button
              className="primary"
              onClick={() => download(out.file, out.file.name)}
            >
              <Download />
              Download WAV
            </button>
          </>
        ) : (
          <button
            disabled={busy || !valid}
            className="primary"
            onClick={render}
          >
            Preview mix
          </button>
        )}
      </div>
    </div>
  );
}
