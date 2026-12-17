import { FFmpeg } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import { audio, type Source, type Options } from "./engine";
export async function encode(
  src: Source,
  o: Options,
  report?: (percent: number) => void,
) {
  const ff = new FFmpeg();
  try {
    await ff.load({
      coreURL: new URL(coreURL, location.href).href,
      wasmURL: new URL(wasmURL, location.href).href,
    });
    const name = "input." + src.type.toLowerCase(),
      ext = o.format === "Frame" ? "png" : o.format.toLowerCase();
    const out = "output." + ext;
    await ff.writeFile(name, new Uint8Array(await src.file.arrayBuffer()));
    if (o.start < 0 || (o.end && o.end <= o.start))
      throw Error("Check trim times");
    const args = ["-i", name];
    if (o.start) args.push("-ss", String(o.start));
    let seconds = 0,
      hasAudio = false,
      hasVideo = false,
      detail = "";
    ff.on("log", ({ message }) => {
      if (message.includes("Stream #") && message.includes("Audio:"))
        hasAudio = true;
      if (message.includes("Stream #") && message.includes("Video:"))
        hasVideo = true;
      const m = message.match(/Duration: (\d+):(\d+):([\d.]+)/);
      if (m) seconds = +m[1] * 3600 + +m[2] * 60 + +m[3];
      if (/error|unknown encoder|invalid/i.test(message)) detail = message;
    });
    await ff.exec(["-i", name]);
    if (!hasAudio && audio.includes(o.format))
      throw Error("No readable audio track found.");
    if (!hasVideo && !audio.includes(o.format))
      throw Error("No readable video track found.");
    if (seconds && o.start >= seconds)
      throw Error("Trim start is beyond the clip.");
    const duration = (o.end || seconds) - o.start;
    let rate = o.video;
    let audioRate = o.rate;
    if (o.shrink && duration > 0) {
      const budget = Math.floor((src.file.size * 0.008 * 0.68) / duration);
      audioRate = Math.min(
        o.rate,
        Math.max(
          32,
          Math.floor(budget * (audio.includes(o.format) ? 1 : 0.28)),
        ),
      );
      rate = Math.min(rate, Math.max(32, budget - (hasAudio ? audioRate : 0)));
    }
    if (o.mediaMB && ["mp4", "webm", "mov", "avi", "mkv"].includes(ext)) {
      if (duration <= 0)
        throw Error("Specify the trim end to calculate target size");
      rate = Math.min(
        o.shrink ? rate : Infinity,
        Math.floor(
          (o.mediaMB * 8388.608 * 0.92) / duration - (hasAudio ? audioRate : 0),
        ),
      );
      if (rate < 20)
        throw Error(
          "Increase target MB or reduce trim duration or audio bitrate.",
        );
    }

    if (o.end) args.push("-t", String(o.end - o.start));
    if (audio.includes(o.format)) {
      args.push("-vn");
      if (o.mono) args.push("-ac", "1");
      if (!["wav", "flac"].includes(ext)) args.push("-b:a", audioRate + "k");
    } else {
      const filters: string[] = [];
      if (o.w || o.h) filters.push("scale=" + (o.w || -2) + ":" + (o.h || -2));
      if (!["png", "gif"].includes(ext))
        filters.push("pad=ceil(iw/2)*2:ceil(ih/2)*2");
      if (filters.length) args.push("-vf", filters.join(","));
      if (!["png", "gif"].includes(ext)) {
        args.push(
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-c:a",
          ext === "webm" ? "libopus" : ext === "avi" ? "libmp3lame" : "aac",
        );
        if (ext !== "webm") args.push("-preset", "veryfast");
      }
      if (ext === "png") args.push("-frames:v", "1");
      else if (ext !== "gif")
        args.push(
          "-c:v",
          ext === "webm" ? "libvpx" : "libx264",
          "-b:v",
          rate + "k",
          "-pix_fmt",
          "yuv420p",
          "-b:a",
          audioRate + "k",
        );
    }
    if (duration > 0 && report)
      ff.on("progress", ({ time }) => {
        if (time >= 0)
          report(Math.min(99, Math.floor(time / 10000 / duration)));
      });
    if (await ff.exec([...args, out]))
      throw Error(
        detail || "Media export failed. Check streams, dimensions and trim.",
      );
    const data = (await ff.readFile(out)) as Uint8Array;
    if (!data.length) throw Error("Empty output");
    return new Blob([new Uint8Array(data)], {
      type:
        ext === "png" || ext === "gif"
          ? "image/" + ext
          : audio.includes(o.format)
            ? "audio/" + (ext === "mp3" ? "mpeg" : ext === "m4a" ? "mp4" : ext)
            : "video/" +
              (ext === "mkv"
                ? "x-matroska"
                : ext === "avi"
                  ? "x-msvideo"
                  : ext === "mov"
                    ? "quicktime"
                    : ext),
    });
  } finally {
    ff.terminate();
  }
}
export async function finalizeRecording(raw: File) {
  const ff = new FFmpeg();
  // Preserve the original recording if the remux worker stalls.
  const timeout = window.setTimeout(() => ff.terminate(), 60000);
  try {
    await ff.load({
      coreURL: new URL(coreURL, location.href).href,
      wasmURL: new URL(wasmURL, location.href).href,
    });
    await ff.writeFile("live.webm", new Uint8Array(await raw.arrayBuffer()));
    if (
      await ff.exec([
        "-i",
        "live.webm",
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-c",
        "copy",
        "ready.webm",
      ])
    )
      throw Error("Could not finalize WebM");
    const data = (await ff.readFile("ready.webm")) as Uint8Array;
    if (!data.length) throw Error("Empty video");
    return new File([new Uint8Array(data)], raw.name, { type: raw.type });
  } finally {
    clearTimeout(timeout);
    ff.terminate();
  }
}
