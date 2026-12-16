export const defaults = {
  format: "JPG",
  w: 0,
  h: 0,
  q: 85,
  mode: "Under",
  limit: 100,
  min: 20,
  target: false,
  start: 0,
  end: 0,
  rate: 192,
  mono: false,
  video: 1800,
  fit: "Stretch",
  pages: "",
  rotate: 0,
};
export type Options = typeof defaults;
export const audio = ["MP3", "WAV", "M4A", "AAC", "FLAC"];
export const video = ["MP4", "WebM", "MOV", "GIF", "Frame", ...audio];
export const images = ["JPG", "PNG", "WebP", "PDF"];
export const bytes = (n: number) =>
  n < 1024
    ? n + " B"
    : n < 1048576
      ? (n / 1024).toFixed(2) + " KB"
      : (n / 1048576).toFixed(2) + " MB";
export async function inspect(file: File) {
  const b = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const s = String.fromCharCode(...b);
  const type = s.startsWith("ÿØÿ")
    ? "JPG"
    : s.startsWith("\x89PNG")
      ? "PNG"
      : s.slice(8, 12) === "WEBP"
        ? "WebP"
        : s.startsWith("%PDF")
          ? "PDF"
          : s.startsWith("GIF8")
            ? "GIF"
            : s.slice(4, 8) === "ftyp"
              ? s.includes("qt ")
                ? "MOV"
                : s.includes("M4A")
                  ? "M4A"
                  : "MP4"
              : s.startsWith("RIFF") && s.includes("WAVE")
                ? "WAV"
                : s.startsWith("fLaC")
                  ? "FLAC"
                  : s.startsWith("ID3")
                    ? "MP3"
                    : s.startsWith("OggS")
                      ? "OGG"
                      : s.startsWith("\x1aEß£")
                        ? "WebM"
                        : b[0] === 255 && (b[1] & 224) === 224
                          ? b[1] & 6
                            ? "MP3"
                            : "AAC"
                          : "Unknown";
  const kind = images.slice(0, 3).includes(type)
    ? "image"
    : audio.includes(type) || type === "OGG"
      ? "audio"
      : video.includes(type)
        ? "video"
        : type === "PDF"
          ? "pdf"
          : "unknown";
  const mismatch =
    file.name.split(".").pop()?.toLowerCase().replace("jpeg", "jpg") !==
    type.toLowerCase();
  let w = 0,
    h = 0,
    issue = "";
  try {
    if (kind === "image") {
      const bitmap = await createImageBitmap(file);
      w = bitmap.width;
      h = bitmap.height;
      bitmap.close();
    }
    if (kind === "pdf") {
      const { PDFDocument } = await import("pdf-lib");
      await PDFDocument.load(await file.arrayBuffer());
    }
  } catch {
    issue = "Unreadable or protected file";
  }
  if (kind === "unknown") issue = "Unsupported file signature";
  return {
    file,
    type,
    kind,
    mismatch,
    w,
    h,
    issue,
    url: URL.createObjectURL(
      kind === "pdf" ? file.slice(0, file.size, "application/pdf") : file,
    ),
  };
}
export type Source = Awaited<ReturnType<typeof inspect>>;
function chunk(length: number) {
  const a = new Uint8Array(length);
  new DataView(a.buffer).setUint32(0, length - 12);
  a.set([112, 97, 68, 100], 4);
  let crc = -1;
  for (const v of a.subarray(4, -4)) {
    crc ^= v;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  new DataView(a.buffer).setUint32(length - 4, ~crc);
  return a;
}
function pad(blob: Blob, n: number) {
  if (n > 32 * 1024 * 1024) throw Error("Padding limited to 32 MB");
  const type = blob.type;
  if (type === "image/png" && n >= 12)
    return new Blob([blob.slice(0, -12), chunk(n), blob.slice(-12)], { type });
  if (type === "image/jpeg" && n >= 4) {
    const parts: BlobPart[] = [blob.slice(0, 2)];
    while (n) {
      const len = n > 65537 ? Math.min(65537, n - 4) : n;
      const a = new Uint8Array(len);
      a.set([255, 254, (len - 2) >> 8, len - 2]);
      parts.push(a);
      n -= len;
    }
    return new Blob([...parts, blob.slice(2)], { type });
  }
  return blob;
}
export async function makePDF(files: Blob[]) {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  for (const file of files) {
    const data = await file.arrayBuffer();
    if (file.type === "application/pdf") {
      const doc = await PDFDocument.load(data);
      for (const page of await pdf.copyPages(doc, doc.getPageIndices()))
        pdf.addPage(page);
    } else {
      const img = await pdf.embedJpg(data);
      pdf.addPage([img.width, img.height]).drawImage(img);
    }
  }
  return new Blob([new Uint8Array(await pdf.save())], {
    type: "application/pdf",
  });
}
export async function processFile(src: Source, o: Options) {
  if (src.issue) throw Error(src.issue);
  if (src.kind === "pdf") {
    const { PDFDocument, degrees } = await import("pdf-lib");
    const input = await PDFDocument.load(await src.file.arrayBuffer());
    const doc = await PDFDocument.create();
    const indices: number[] = [];
    if (o.pages.trim()) {
      for (const token of o.pages.split(",")) {
        const range = token.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
        if (!range) throw Error("Use page numbers like 1, 3-5");
        const start = Number(range[1]),
          end = Number(range[2] || range[1]);
        if (start < 1 || end < start || end > input.getPageCount())
          throw Error("Page range outside PDF");
        for (let i = start; i <= end; i++) indices.push(i - 1);
      }
    } else indices.push(...input.getPageIndices());
    for (const page of await doc.copyPages(input, indices)) {
      page.setRotation(degrees((page.getRotation().angle + o.rotate) % 360));
      doc.addPage(page);
    }
    return new Blob([new Uint8Array(await doc.save())], {
      type: "application/pdf",
    });
  }
  if (src.kind !== "image") return (await import("./media")).encode(src, o);
  const w = o.w || Math.round(((o.h || src.h) * src.w) / src.h),
    h = o.h || Math.round((w * src.h) / src.w);
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    w * h > 32000000 ||
    Math.max(w, h) > 16384
  )
    throw Error("Use whole dimensions within 32 MP and 16384 px per side");
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const type =
    o.format === "PNG"
      ? "image/png"
      : o.format === "WebP"
        ? "image/webp"
        : "image/jpeg";
  if (type === "image/jpeg") {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, w, h);
  }
  const img = await createImageBitmap(src.file);
  ctx.imageSmoothingQuality = "high";
  const scale =
    o.fit === "Crop"
      ? Math.max(w / src.w, h / src.h)
      : Math.min(w / src.w, h / src.h);
  const dw = o.fit === "Stretch" ? w : scale * src.w,
    dh = o.fit === "Stretch" ? h : scale * src.h;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  img.close();
  async function render(q: number) {
    const blob = await new Promise<Blob>((ok, fail) =>
      c.toBlob(
        (b) =>
          b?.type === type
            ? ok(b)
            : fail(Error("Browser cannot export " + o.format)),
        type,
        q / 100,
      ),
    );
    return o.format === "PDF" ? makePDF([blob]) : blob;
  }
  let out = await render(o.q);
  if (o.target) {
    const cap = Math.round(o.limit * 1024),
      min =
        o.mode === "Between"
          ? Math.round(o.min * 1024)
          : o.mode === "Exact"
            ? cap
            : 0;
    if (cap <= 0 || min < 0 || min > cap) throw Error("Check target range");
    if (type !== "image/png" && (out.size > cap || out.size < min)) {
      let lo = 1,
        hi = 100,
        best: Blob | undefined;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const b = await render(mid);
        if (b.size <= cap) {
          best = b;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      out = best || (await render(1));
    }
    if (out.size < min) out = pad(out, cap - out.size);
  }
  return out;
}
export function command(input: string) {
  const s = input.toLowerCase(),
    p: Partial<Options> = {};
  const f = images.find((x) =>
    s.replace("jpeg", "jpg").includes(x.toLowerCase()),
  );
  if (f) p.format = f;
  const d = s.match(/(\d+)\s*[x×]\s*(\d+)/);
  if (d) {
    p.w = +d[1];
    p.h = +d[2];
  }
  const size = s.match(
    /(?:(\d+(?:\.\d+)?)\s*(?:kb)?\s*(?:and|to|-)\s*)?(\d+(?:\.\d+)?)\s*(kb|mb|bytes)/,
  );
  if (size) {
    const unit = size[3] === "mb" ? 1024 : size[3] === "bytes" ? 1 / 1024 : 1;
    p.target = true;
    p.limit = +size[2] * unit;
    p.mode = size[1] ? "Between" : s.includes("exact") ? "Exact" : "Under";
    if (size[1]) p.min = +size[1] * unit;
  }
  const q = s.match(/(\d+)%/);
  if (q) p.q = Math.max(1, Math.min(100, +q[1]));
  return p;
}
