import { useState, useRef, useEffect } from "react";
import { createWorker, OEM, type Worker } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import { previewPage, pages } from "./pdf";
import type { Source } from "./engine";

export default function Scanner({
  src,
  download,
}: {
  src: Source;
  download: (file: Blob, name: string) => void;
}) {
  const [text, set] = useState(""),
    [lang, language] = useState("eng"),
    [selection, choose] = useState("1"),
    [status, note] = useState(""),
    [busy, work] = useState(false);
  const alive = useRef(true),
    worker = useRef<Worker | null>(null);
  useEffect(
    () => () => {
      alive.current = false;
      void worker.current?.terminate();
    },
    [],
  );
  async function scan() {
    work(true);
    note("Loading local recognition data…");
    try {
      let part = "";
      const job = await createWorker(lang, OEM.LSTM_ONLY, {
        langPath: location.origin + "/ocr",
        workerPath,
        corePath: corePath + "#engine.js",
        cacheMethod: "none",
        logger: (m) => {
          if (m.status === "recognizing text")
            note(part + " · " + Math.round(m.progress * 100) + "%");
        },
      });
      worker.current = job;
      if (!alive.current) return;
      const numbers =
        src.kind === "pdf"
          ? pages(
              selection,
              (
                await (
                  await import("pdf-lib")
                ).PDFDocument.load(await src.file.arrayBuffer())
              ).getPageCount(),
            )
          : [0];
      const result: string[] = [];
      for (const n of numbers) {
        if (!alive.current) return;
        part = "Page " + (n + 1);
        note(part + " · Reading…");
        const source =
          src.kind === "pdf"
            ? (await previewPage(src.file, n + 1)).canvas
            : src.file;
        result.push((await job.recognize(source)).data.text.trim());
      }
      set(result.join("\n\n"));
      note(
        result.some(Boolean)
          ? "Review and correct the text before use."
          : "No text detected. Try a clearer scan.",
      );
    } catch (e) {
      note(String(e));
    } finally {
      await worker.current?.terminate();
      worker.current = null;
      work(false);
    }
  }
  const stem = src.file.name.replace(/\.[^.]+$/, "") + "-scan";
  return (
    <>
      <div className="fields">
        <label>
          Language
          <select
            disabled={busy}
            value={lang}
            onChange={(e) => language(e.target.value)}
          >
            <option value="eng">English</option>
            <option value="hin">Hindi</option>
          </select>
        </label>
        {src.kind === "pdf" && (
          <label>
            Pages
            <input
              type="text"
              value={selection}
              placeholder="All or 1, 3-5"
              onChange={(e) => choose(e.target.value)}
            />
          </label>
        )}
        <button className="primary" disabled={busy} onClick={scan}>
          Scan text
        </button>
      </div>
      <p role="status">
        {status || "Works locally. Closing this window discards your text."}
      </p>
      <textarea
        aria-label="Scanned text"
        disabled={busy}
        rows={12}
        value={text}
        onChange={(e) => set(e.target.value)}
      />
      <div className="row">
        <button
          disabled={!text || busy}
          onClick={() =>
            navigator.clipboard
              .writeText(text)
              .then(() => note("Copied"))
              .catch(() => note("Select and copy the text manually."))
          }
        >
          Copy text
        </button>
        <button
          disabled={!text || busy}
          onClick={() =>
            download(new Blob([text], { type: "text/plain" }), stem + ".txt")
          }
        >
          Save TXT
        </button>
        <button
          disabled={!text || busy}
          onClick={async () => {
            const { Document, Paragraph, Packer } = await import("docx");
            download(
              await Packer.toBlob(
                new Document({
                  sections: [
                    {
                      children: text
                        .split("\n")
                        .map((line) => new Paragraph(line)),
                    },
                  ],
                }),
              ),
              stem + ".docx",
            );
          }}
        >
          Save Word
        </button>
      </div>
    </>
  );
}
