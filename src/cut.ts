import { FFmpeg } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import type { Source } from "./engine";

export type Clip = {
  source: Source;
  duration: number;
  start: number;
  end: number;
  caption: string;
  volume: number;
  width: number;
  height: number;
};
export const lengthOf = (c: Clip) => c.end - c.start;
export function loadClip(source: Source): Promise<Clip> {
  return new Promise((ok, no) => {
    const el = document.createElement("video");
    const finish = () => {
      clearTimeout(timer);
      el.removeAttribute("src");
      el.load();
    };
    const fail = () => {
      el.onerror = null;
      finish();
      no(Error("Cannot preview this format. Convert to MP4 or WAV first."));
    };
    const timer = setTimeout(fail, 15000);
    el.onloadedmetadata = () => {
      if (!isFinite(el.duration) || el.duration <= 0) return fail();
      ok({
        source,
        duration: el.duration,
        start: 0,
        end: el.duration,
        caption: "",
        volume: 100,
        width: el.videoWidth,
        height: el.videoHeight,
      });
      el.onerror = null;
      finish();
    };
    el.onerror = fail;
    el.preload = "metadata";
    el.src = source.url;
  });
}
function captionCanvas(text: string, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!,
    size = Math.max(12, Math.round(h * 0.059));
  ctx.font = "bold " + size + "px sans-serif";
  ctx.textAlign = "center";
  const width = Math.min(w * 0.92, ctx.measureText(text).width + size);
  ctx.fillStyle = "rgba(0,0,0,.78)";
  ctx.fillRect((w - width) / 2, h * 0.9 - size * 1.14, width, size * 1.55);
  ctx.fillStyle = "white";
  ctx.fillText(text, w / 2, h * 0.9, w * 0.86);
  return c;
}
async function captionPNG(text: string, w: number, h: number) {
  const c = captionCanvas(text, w, h);
  const blob = await new Promise<Blob>((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(Error("Subtitle unavailable")))),
  );
  return new Uint8Array(await blob.arrayBuffer());
}
export type Frame = "original" | "portrait" | "square" | "fit" | "landscape";
export async function movie(
  clips: Clip[],
  music: Source | undefined,
  mix: number,
  signal: AbortSignal,
  report: (s: string) => void,
  frame: Frame = "original",
) {
    const first = clips[0],
      w =
        frame === "original"
          ? Math.max(2, Math.round(first.width / 2) * 2)
          : frame === "landscape"
            ? 1280
            : 720,
      h =
        frame === "original"
          ? Math.max(2, Math.round(first.height / 2) * 2)
          : frame === "square" || frame === "landscape"
            ? 720
            : 1280;
    const crop = frame === "portrait" || frame === "square";

  signal.throwIfAborted();
  if (clips.length === 1 && !music && first.volume === 100 && "VideoEncoder" in window) {
    report("Preparing browser MP4 encoder...");
    try {
      const { renderClip } = await import("./renderClip");
      return await renderClip(first, w, h, crop,
        first.caption.trim() ? captionCanvas(first.caption, w, h) : undefined,
        signal, report);
    } catch (error) {
      signal.throwIfAborted();
      console.warn("Browser MP4 export unavailable", error);
    }
  }
  const ff = new FFmpeg();
  const stop = () => ff.terminate();
  signal.addEventListener("abort", stop);
  try {
    report("Loading video engine…");
    const url = new URL(wasmURL, location.href).href;
    let compressed: string | undefined;
    if (import.meta.env.PROD && typeof DecompressionStream !== "undefined") {
      try {
        let bytes = 0;
        const loadPart = async (i: number) => {
          for (let attempt = 0; ; attempt++) {
            try {
              const res = await fetch(url + ".part" + i, {
                signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
              });
              if (!res.ok) throw Error("Engine unavailable");
              const part = await res.arrayBuffer();
              bytes += part.byteLength;
              report("Loading video engine · " + (bytes / 1048576).toFixed(1) + " MB");
              return part;
            } catch (error) {
              if (signal.aborted || attempt >= 2) throw error;
            }
          }
        };
        const parts: ArrayBuffer[] = [];
        for (let i = 0; i < 12; i += 2) {
          parts.push(...await Promise.all([loadPart(i), loadPart(i + 1)]));
        }
        const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream("gzip"));
        const data = await new Response(stream).arrayBuffer();
        compressed = URL.createObjectURL(new Blob([data], { type: "application/wasm" }));
      } catch {
        signal.throwIfAborted();
        report("Loading uncompressed video engine…");
      }
    }
    try {
      signal.throwIfAborted();
      await ff.load({
        coreURL: new URL(coreURL, location.href).href,
        wasmURL: compressed ?? url,
      });
    } finally {
      if (compressed) URL.revokeObjectURL(compressed);
    }
    const resize = crop
      ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
      : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
    const args: string[] = [],
      filters: string[] = [],
      links: string[] = [],
      captions: { at: number; end: number; text: string }[] = [];
    let sound = false,
      detail = "",
      duration = 0,
      inputs = 0;
    ff.on("log", ({ message }) => {
      if (/Stream #.*Audio:/.test(message)) sound = true;
      if (
        /error|invalid|failed|could not|non.monoton|no such filter|unsupported|not divisible|incorrect|not supported|smaller than/i.test(
          message,
        )
      )
        detail = (detail + " " + message).slice(-650);
    });
    const sources = new Map<Source, { id: number; sound: boolean }>();
    async function input(src: Source) {
      const found = sources.get(src);
      if (found) return found;
      const id = inputs++,
        name = "in" + id + "." + src.type.toLowerCase();
      await ff.writeFile(name, new Uint8Array(await src.file.arrayBuffer()));
      sound = false;
      await ff.exec(["-i", name]);
      if (clips.length === 1 && src === first.source)
        args.push("-ss", String(first.start), "-t", String(lengthOf(first)));
      args.push("-i", name);
      const track = { id, sound };
      sources.set(src, track);
      return track;
    }
    for (const [i, c] of clips.entries()) {
      report("Preparing clip " + (i + 1) + " / " + clips.length);
      const { id, sound } = await input(c.source);
      const len = lengthOf(c);
      const start = clips.length === 1 ? 0 : c.start;
      const end = clips.length === 1 ? len : c.end;
      if (len < 0.05 || c.start < 0 || c.end > c.duration + 0.001)
        throw Error("Check trim points on clip " + (i + 1));
      filters.push(
        "[" +
          id +
          ":v]setpts=PTS-STARTPTS,trim=start=" +
          start +
          ":end=" +
          end +
          ",setpts=PTS-STARTPTS," +
          resize +
          ",setsar=1,fps=30,format=yuv420p[v" +
          i +
          "]",
      );
      const audio = sound
        ? "[" +
          id +
          ":a]aresample=48000:async=1:first_pts=0,atrim=start=" +
          start +
          ":end=" +
          end +
          ",asetpts=N/SR/TB,aformat=channel_layouts=stereo,volume=" +
          c.volume / 100 +
          ",apad"
        : "anullsrc=r=48000:cl=stereo";
      filters.push(audio + ",atrim=duration=" + len + "[a" + i + "]");
      links.push("[v" + i + "][a" + i + "]");
      if (c.caption.trim())
        captions.push({ at: duration, end: duration + len, text: c.caption });
      duration += len;
    }
    if (clips.length > 1)
      filters.push(
        links.join("") + "concat=n=" + clips.length + ":v=1:a=1[video][audio]",
      );
    let v = clips.length > 1 ? "video" : "v0",
      a = clips.length > 1 ? "audio" : "a0";
    if (music) {
      const data = await input(music);
      if (!data.sound) throw Error("Choose a readable soundtrack");
      filters.push(
        "[" + data.id + ":a]volume=" + mix / 100 + "[music]",
        "[" + a + "][music]amix=inputs=2:duration=first:normalize=0[mixed]",
      );
      a = "mixed";
    }
    for (const [i, cue] of captions.entries()) {
      const name = "caption" + i + ".png";
      await ff.writeFile(name, await captionPNG(cue.text, w, h));
      args.push("-i", name);
      filters.push(
        "[" +
          v +
          "][" +
          inputs++ +
          ":v]overlay=enable='between(t," +
          cue.at +
          "," +
          cue.end +
          ")'[sub" +
          i +
          "]",
      );
      v = "sub" + i;
    }
    detail = "";
    ff.on("progress", ({ time }) => {
      if (time >= 0)
        report(
          "Rendering · " +
            Math.min(99, Math.floor(time / 10000 / duration)) +
            "%",
        );
    });
    report("Rendering MP4…");
    const code = await ff.exec([
      ...args,
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[" + v + "]",
      "-map",
      "[" + a + "]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "19",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      "cut.mp4",
    ]);
    if (code)
      throw Error(detail || "Cannot render this timeline. Try shorter clips.");
    const bytes = (await ff.readFile("cut.mp4")) as Uint8Array;
    if (!bytes.length) throw Error("Empty movie");
    return new File([new Uint8Array(bytes)], "ByteForge-cut.mp4", {
      type: "video/mp4",
    });
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}
