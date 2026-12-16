import { FFmpeg } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import { audio, type Source, type Options } from "./engine";
export async function encode(src: Source, o: Options) {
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
    const args = ["-ss", String(o.start), "-i", name];
    if (o.end) args.push("-t", String(o.end - o.start));
    if (audio.includes(o.format)) {
      args.push("-vn");
      if (o.mono) args.push("-ac", "1");
      if (!["wav", "flac"].includes(ext)) args.push("-b:a", o.rate + "k");
    } else {
      if (o.w || o.h)
        args.push("-vf", "scale=" + (o.w || -2) + ":" + (o.h || -2));
      if (ext === "png") args.push("-frames:v", "1");
      else if (ext !== "gif")
        args.push(
          "-c:v",
          ext === "webm" ? "libvpx" : "libx264",
          "-b:v",
          o.video + "k",
          "-pix_fmt",
          "yuv420p",
          "-b:a",
          o.rate + "k",
        );
    }
    if (await ff.exec([...args, out]))
      throw Error("Media export failed. Check streams, dimensions and trim.");
    const data = (await ff.readFile(out)) as Uint8Array;
    if (!data.length) throw Error("Empty output");
    return new Blob([new Uint8Array(data)], {
      type:
        ext === "png" || ext === "gif"
          ? "image/" + ext
          : audio.includes(o.format)
            ? "audio/" + (ext === "m4a" ? "mp4" : ext)
            : "video/" + (ext === "mov" ? "quicktime" : ext),
    });
  } finally {
    ff.terminate();
  }
}
