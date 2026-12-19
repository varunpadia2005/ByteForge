import type { Clip } from "./cut";

export type Sample = { time: number; motion: number; thumb: string };

export async function scan(
  clip: Clip,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const canvas = document.createElement("canvas");
  canvas.width = 144;
  canvas.height = 81;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const samples: Sample[] = [];
  let previous: Uint8ClampedArray | undefined;
  function wait(event: string) {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(fail, 9000);
      function clear() {
        clearTimeout(timer);
        signal.removeEventListener("abort", fail);
        video.removeEventListener("error", fail);
        video.removeEventListener(event, done);
      }
      function done() {
        clear();
        resolve();
      }
      function fail() {
        clear();
        reject(Error("Scene scan unavailable. Select a start time manually."));
      }
      signal.addEventListener("abort", fail);
      video.addEventListener("error", fail);
      video.addEventListener(event, done);
    });
  }
  try {
    const loaded = wait("loadeddata");
    video.src = clip.source.url;
    await loaded;
    const n = Math.min(160, Math.max(2, Math.ceil(clip.duration * 2)));
    for (let i = 0; i < n; i++) {
      signal.throwIfAborted();
      const time = (i * clip.duration) / n;
      if (i) {
        const sought = wait("seeked");
        video.currentTime = time;
        await sought;
      }
      const scale = Math.min(
        canvas.width / video.videoWidth,
        canvas.height / video.videoHeight,
      );
      const w = video.videoWidth * scale,
        h = video.videoHeight * scale;
      ctx.drawImage(video, (144 - w) / 2, (81 - h) / 2, w, h);
      const pixels = ctx.getImageData(0, 0, 144, 81).data;
      let delta = 0;
      if (previous)
        for (let p = 0; p < pixels.length; p += 16) {
          for (let c = 0; c < 3; c++)
            delta += Math.abs(pixels[p + c] - previous[p + c]);
        }
      samples.push({
        time,
        motion: (delta * 16) / (pixels.length * 3),
        thumb: canvas.toDataURL("image/jpeg", 0.65),
      });
      previous = pixels;
      progress(Math.round((100 * (i + 1)) / n));
    }
    return samples;
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

export function highlights(
  duration: number,
  length: number,
  samples: Sample[],
  sort: string,
) {
  const last = Math.max(0, duration - length);
  const count = Math.min(300, Math.ceil(last / Math.max(1, length / 4)));
  const candidates = Array.from({ length: count + 1 }, (_, i) => {
    const start =
      i === count ? last : Math.round(((i * last) / count) * 100) / 100;
    const frames = samples.filter(
      (s) => s.time > start && s.time < start + length,
    );
    const average = (list: Sample[]) =>
      list.reduce((sum, s) => sum + s.motion, 0) / Math.max(1, list.length);
    const opening = average(
      frames.slice(0, Math.max(1, Math.ceil(frames.length * 0.2))),
    );
    const motion = average(frames);
    const score =
      sort === "Time order"
        ? -start
        : sort === "Most motion"
          ? motion
          : sort === "Strong opening"
            ? opening
            : opening * 0.6 + motion * 0.4;
    const peak = frames.reduce<Sample | undefined>(
      (best, frame) => (!best || frame.motion > best.motion ? frame : best),
      undefined,
    );
    const thumb =
      peak?.thumb ?? samples.filter((s) => s.time <= start).at(-1)?.thumb;
    return { start, score, thumb, motion, opening };
  }).sort((a, b) => b.score - a.score);
  const picks: typeof candidates = [];
  for (const c of candidates) {
    if (picks.every((p) => Math.abs(c.start - p.start) >= length * 0.65))
      picks.push(c);
    if (picks.length === 8) break;
  }
  return picks;
}
