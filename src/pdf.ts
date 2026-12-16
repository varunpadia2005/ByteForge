import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerURL from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Options, Source } from "./engine";
GlobalWorkerOptions.workerSrc = workerURL;
export function pages(raw: string, count: number) {
  if (!raw.trim()) return Array.from({ length: count }, (_, i) => i);
  const list: number[] = [];
  for (const token of raw.split(",")) {
    const m = token.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw Error("Use page numbers like 1, 3-5");
    const start = +m[1],
      end = +(m[2] || m[1]);
    if (start < 1 || end < start || end > count)
      throw Error("Choose pages 1 to " + count);
    for (let i = start; i <= end; i++) list.push(i - 1);
  }
  return list;
}
export async function convertPDF(src: Source, o: Options) {
  const task = getDocument({
    data: await src.file.arrayBuffer(),
    useSystemFonts: true,
  });
  try {
    const input = await task.promise;
    const nums = pages(o.pages, input.numPages);
    if (["TXT", "DOCX"].includes(o.format)) {
      const texts: string[] = [];
      for (const n of nums) {
        const page = await input.getPage(n + 1);
        const content = await page.getTextContent();
        texts.push(
          content.items
            .map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : " ") : ""))
            .join("")
            .trim(),
        );
        page.cleanup();
      }
      if (!texts.some(Boolean))
        throw Error(
          "No selectable text. This scan needs OCR. Try PNG or PPTX instead.",
        );
      if (o.format === "TXT")
        return new Blob([texts.join("\n\n")], { type: "text/plain" });
      const { Document, Paragraph, Packer } = await import("docx");
      const doc = new Document({
        sections: texts.map((t) => ({
          children: t.split("\n").map((text) => new Paragraph(text)),
        })),
      });
      return Packer.toBlob(doc);
    }
    const pdf =
      o.format === "PDF"
        ? await (await import("pdf-lib")).PDFDocument.create()
        : null;
    const slides =
      o.format === "PPTX" ? new (await import("pptxgenjs")).default() : null;
    const zip =
      !pdf && !slides && nums.length > 1
        ? new (await import("jszip")).default()
        : null;
    const mime =
      o.format === "PNG"
        ? "image/png"
        : o.format === "WebP"
          ? "image/webp"
          : "image/jpeg";
    for (const [order, n] of nums.entries()) {
      const page = await input.getPage(n + 1);
      const rotation = (page.rotate + o.rotate) % 360;
      const base = page.getViewport({ scale: 1, rotation });
      const scale = Math.min(
        o.dpi / 72,
        Math.sqrt(16000000 / (base.width * base.height)),
        8192 / Math.max(base.width, base.height),
      );
      const viewport = page.getViewport({ scale, rotation });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      page.cleanup();
      if (slides) {
        if (!order) {
          slides.defineLayout({
            name: "Pages",
            width: 10,
            height: (10 * base.height) / base.width,
          });
          slides.layout = "Pages";
        }
        const size = slides.presLayout;
        const sw = size.width / 914400,
          sh = size.height / 914400;
        const ratio = Math.min(sw / base.width, sh / base.height);
        const w = base.width * ratio,
          h = base.height * ratio;
        slides.addSlide().addImage({
          data: canvas.toDataURL(mime, o.q / 100),
          x: (sw - w) / 2,
          y: (sh - h) / 2,
          w,
          h,
        });
      } else {
        const blob = await new Promise<Blob>((ok, fail) =>
          canvas.toBlob(
            (b) =>
              b?.type === mime ? ok(b) : fail(Error("Cannot render page")),
            mime,
            o.q / 100,
          ),
        );
        if (pdf) {
          const img = await pdf.embedJpg(await blob.arrayBuffer());
          pdf
            .addPage([base.width, base.height])
            .drawImage(img, { width: base.width, height: base.height });
        } else if (zip)
          zip.file(
            order + 1 + "-page-" + (n + 1) + "." + o.format.toLowerCase(),
            blob,
          );
        else return blob;
      }
      canvas.width = canvas.height = 0;
    }
    if (pdf)
      return new Blob([new Uint8Array(await pdf.save())], {
        type: "application/pdf",
      });
    if (slides) {
      const blob = (await slides.write({ outputType: "blob" })) as Blob;
      return blob.slice(
        0,
        blob.size,
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      );
    }
    if (zip) return zip.generateAsync({ type: "blob" });
    throw Error("No pages selected");
  } finally {
    await task.destroy();
  }
}
export async function previewPage(blob: Blob, num: number) {
  const task = getDocument({
    data: await blob.arrayBuffer(),
    useSystemFonts: true,
  });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(Math.min(num, doc.numPages));
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(2, 1400 / Math.max(base.width, base.height)),
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return { count: doc.numPages, canvas };
  } finally {
    await task.destroy();
  }
}
