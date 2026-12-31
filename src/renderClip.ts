import { Input, BlobSource, ALL_FORMATS, Output, BufferTarget, Mp4OutputFormat, Conversion, QUALITY_HIGH } from "mediabunny";
import type { Clip } from "./cut";

export async function renderClip(
  clip: Clip, width: number, height: number, crop: boolean,
  caption: HTMLCanvasElement | undefined, signal: AbortSignal, report: (s: string) => void,
) {
  signal.throwIfAborted();
  const input = new Input({ source: new BlobSource(clip.source.file), formats: ALL_FORMATS });
  try {
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat(), target });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false })!;
    const conversion = await Conversion.init({
      input, output,
      trim: { start: clip.start, end: clip.end },
      video: {
        width, height, fit: crop ? "cover" : "contain",
        codec: "avc", bitrate: QUALITY_HIGH,
        process: caption ? (sample) => {
          sample.draw(ctx, 0, 0, width, height);
          ctx.drawImage(caption, 0, 0);
          return canvas;
        } : undefined,
      },
      audio: { codec: "aac" },
    });
    if (!conversion.isValid || conversion.discardedTracks.length)
      throw Error("Cannot preserve every source track");
    const cancel = () => { void conversion.cancel(); };
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel);
    try {
      conversion.onProgress = (fraction) => report("Rendering MP4 in browser " + Math.round(fraction * 100) + "%");
      await conversion.execute();
      signal.throwIfAborted();
      if (!target.buffer?.byteLength) throw Error("Empty MP4");
      return new File([target.buffer], "ByteForge-cut.mp4", { type: "video/mp4" });
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  } finally {
    input.dispose();
  }
}
