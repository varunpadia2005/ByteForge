import { useEffect, useRef, useState } from "react";
import { Circle, Pause, Play, Square } from "lucide-react";

import { bytes } from "./engine";
import { readTake, mix } from "./sound";
import "./timeline.css";
import "./studio.css";

type Props = {
  save: (file: File, edit: boolean) => void;
  download: (file: File, name: string) => void;
  lock: (flag: boolean) => void;
};
export default function Recorder({ save, download, lock }: Props) {
  const [mode, choose] = useState("Screen"),
    [mic, microphone] = useState(false),
    [system, speaker] = useState(false);
  const [buffered, setBuffered] = useState(false);
  const [phase, stage] = useState("Idle"),
    [error, fail] = useState(""),
    [seconds, tick] = useState(0),
    [out, set] = useState<{ file: File; url: string }>();
  const preview = useRef<HTMLVideoElement>(null),
    record = useRef<MediaRecorder | null>(null);
  const release = useRef(() => {}),
    alive = useRef(true);
  const active = phase === "Recording" || phase === "Paused";
  useEffect(
    () => () => {
      alive.current = false;
      release.current();
    },
    [],
  );
  useEffect(
    () => () => {
      if (out) URL.revokeObjectURL(out.url);
    },
    [out],
  );
  function stop() {
    const rec = record.current;
    if (rec && rec.state !== "inactive") {
      stage("Preparing preview");
      rec.stop();
    }
    release.current();
  }
  async function start() {
    fail("");
    tick(0);
    setBuffered(false);
    stage("Waiting for permission");
    const streams: MediaStream[] = [];
    let timer: number | undefined, ctx: AudioContext | undefined;
    const audioOnly = mode === "Microphone";
    const clean = () => {
      clearInterval(timer);
      for (const s of streams) s.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== "closed") void ctx.close();
      if (preview.current) preview.current.srcObject = null;
    };
    release.current = clean;
    function keep(s: MediaStream) {
      streams.push(s);
      if (!alive.current) {
        clean();
        throw Error("Closed");
      }
      return s;
    }
    try {
      if (!navigator.mediaDevices || !window.MediaRecorder)
        throw Error(
          "Recording needs a supported browser on localhost or HTTPS.",
        );
      if (mode === "Screen" && !navigator.mediaDevices.getDisplayMedia)
        throw Error(
          "Screen capture is unavailable. Try desktop Chrome or Edge.",
        );
      const primary = keep(
        await (mode === "Screen"
          ? navigator.mediaDevices.getDisplayMedia({
              video: { frameRate: 30 },
              audio: system,
            })
          : navigator.mediaDevices.getUserMedia({
              video: !audioOnly,
              audio: audioOnly || mic,
            })),
      );
      const selected =
        primary.getVideoTracks()[0] || primary.getAudioTracks()[0];
      if (!selected) throw Error("No input track available");
      if (mode === "Screen" && system && !primary.getAudioTracks().length)
        fail(
          "Shared source provided no sound. Select a tab and enable audio to include it.",
        );
      if (mode === "Screen" && mic)
        keep(await navigator.mediaDevices.getUserMedia({ audio: true }));
      if (selected.readyState === "ended")
        throw Error("Sharing stopped before recording started.");
      const sounds = streams.flatMap((s) => s.getAudioTracks());
      const combined = keep(new MediaStream(primary.getVideoTracks()));
      if (sounds.length === 1) combined.addTrack(sounds[0]);
      if (sounds.length > 1) {
        ctx = new AudioContext();
        const dest = ctx.createMediaStreamDestination();
        for (const sound of sounds) {
          const gain = ctx.createGain();
          gain.gain.value = 0.65;
          ctx
            .createMediaStreamSource(new MediaStream([sound]))
            .connect(gain)
            .connect(dest);
        }
        await ctx.resume();
        combined.addTrack(dest.stream.getAudioTracks()[0]);
      }
      if (!alive.current) {
        clean();
        return;
      }
      // Some browsers default to AV1, which our local timeline cannot decode.
      const type = audioOnly
        ? "audio/webm"
        : ["vp8", "vp9"]
            .map(
              (codec) =>
                "video/webm;codecs=" + codec + (sounds.length ? ",opus" : ""),
            )
            .find((value) => MediaRecorder.isTypeSupported(value));

      if (!type || !MediaRecorder.isTypeSupported(type))
        throw Error("WebM recording unavailable. Try Chrome or Edge.");
      const rec = new MediaRecorder(combined, { mimeType: type });
      record.current = rec;
      const parts: Blob[] = [];
      let startTime = performance.now(),
        pausedAt = 0,
        pausedTotal = 0;
      const elapsed = () =>
        (pausedAt || performance.now()) - startTime - pausedTotal;
      rec.ondataavailable = (e) => {
        if (e.data.size) {
          parts.push(e.data);
          if (parts.length === 1) setBuffered(true);
        }
      };
      rec.onpause = () => {
        pausedAt = performance.now();
        stage("Paused");
      };
      rec.onresume = () => {
        pausedTotal += performance.now() - pausedAt;
        pausedAt = 0;
        stage("Recording");
      };
      rec.onerror = () => {
        fail("Recording interrupted. Check the preview.");
        stop();
      };
      rec.onstop = async () => {
        tick(Math.floor(elapsed() / 1000));
        stage("Preparing preview");
        clean();
        record.current = null;
        try {
          if (!parts.length)
            throw Error("Empty recording. Record a longer clip.");
          const raw = new File(parts, mode + "-" + Date.now() + ".webm", {
            type,
          });
          const file = audioOnly
            ? new File(
                [mix([await readTake(raw)], false, false).file],
                raw.name.replace(".webm", ".wav"),
                { type: "audio/wav" },
              )
            : await import("./media")
                .then((m) => m.finalizeRecording(raw))
                .catch(() => {
                  fail("Saved raw WebM. Preview seeking may be unavailable.");
                  return raw;
                });
          if (alive.current) {
            set({ file, url: URL.createObjectURL(file) });
            stage("Ready");
          }
        } catch (e) {
          fail(String(e));
          stage("Idle");
        } finally {
          lock(false);
        }
      };
      selected.addEventListener("ended", stop, { once: true });
      if (preview.current && !audioOnly) preview.current.srcObject = combined;
      rec.start(500);
      startTime = performance.now();
      lock(true);
      stage("Recording");
      timer = window.setInterval(() => tick(Math.floor(elapsed() / 1000)), 250);
    } catch (e) {
      clean();
      if (!alive.current) return;
      fail(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "Permission denied or cancelled. Choose a source and allow access to start."
          : String(e),
      );
      stage("Idle");
      lock(false);
    }
  }
  return (
    <div className="timeline">
      {phase === "Idle" && (
        <>
          <div className="tabs">
            {["Screen", "Webcam", "Microphone"].map((x) => (
              <button
                key={x}
                className={mode === x ? "active" : ""}
                onClick={() => {
                  choose(x);
                  fail("");
                }}
              >
                {x}
              </button>
            ))}
          </div>
          {mode === "Screen" && (
            <label>
              <input
                type="checkbox"
                checked={system}
                onChange={(e) => speaker(e.target.checked)}
              />{" "}
              Include shared audio when available
            </label>
          )}
          {mode !== "Microphone" && (
            <label>
              <input
                type="checkbox"
                checked={mic}
                onChange={(e) => microphone(e.target.checked)}
              />{" "}
              Include microphone
            </label>
          )}
          <p>
            Capture stays on this device. Record short clips and stop to
            preview. Closing the preview discards unsaved footage.
          </p>
        </>
      )}
      <div className="line">
        <code className={phase === "Recording" ? "recording" : ""}>
          {phase} · {Math.floor(seconds / 60)}:
          {String(seconds % 60).padStart(2, "0")}
        </code>
        {out && <code>{bytes(out.file.size)}</code>}
      </div>
      {out ? (
        mode === "Microphone" ? (
          <audio controls src={out.url} />
        ) : (
          <div className="monitor">
            <video controls src={out.url} />
          </div>
        )
      ) : (
        <div className="monitor" hidden={!active || mode === "Microphone"}>
          <video muted autoPlay playsInline ref={preview} />
        </div>
      )}
      {error && <small role="alert">{error}</small>}
      <div className="editbar">
        {phase === "Idle" ? (
          <button className="primary" onClick={start}>
            <Circle />
            Start recording
          </button>
        ) : active ? (
          <>
            <button
              disabled={!buffered}
              title={
                buffered ? undefined : "Waiting for the first recorded data"
              }
              onClick={() =>
                phase === "Recording"
                  ? record.current?.pause()
                  : record.current?.resume()
              }
            >
              {phase === "Recording" ? (
                <>
                  <Pause />
                  Pause
                </>
              ) : (
                <>
                  <Play />
                  Resume
                </>
              )}
            </button>
            <button className="primary" onClick={stop}>
              <Square />
              Stop recording
            </button>
          </>
        ) : out ? (
          <>
            <button
              onClick={() => {
                set(undefined);
                stage("Idle");
                tick(0);
                fail("");
              }}
            >
              Discard & retry
            </button>
            <button onClick={() => download(out.file, out.file.name)}>
              Download recording
            </button>
            <button onClick={() => save(out.file, false)}>Add to queue</button>
            <button className="primary" onClick={() => save(out.file, true)}>
              Edit recording
            </button>
          </>
        ) : (
          <progress />
        )}
      </div>
    </div>
  );
}
