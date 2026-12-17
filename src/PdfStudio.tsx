import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight, Trash2, RotateCw } from "lucide-react";
import { PDFDocument, degrees } from "pdf-lib";
import { getDocument } from "pdfjs-dist";
import { previewPage } from "./pdf";
import { Studio, useHistory } from "./Studio";
type Sheet = { number: number; turn: number; mark?: Blob; thumb: string };
export default function PdfStudio({
  file,
  apply,
}: {
  file: File;
  apply: (b: Blob) => void;
}) {
  const [initial, load] = useState<Sheet[]>(),
    [error, fail] = useState("");
  useEffect(() => {
    let disposed = false;
    async function read() {
      const task = getDocument({
        data: await file.arrayBuffer(),
        useSystemFonts: true,
      });
      try {
        const doc = await task.promise,
          items: Sheet[] = [];
        for (let number = 1; number <= doc.numPages && !disposed; number++) {
          const page = await doc.getPage(number);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({
            scale: 190 / Math.max(base.width, base.height),
          });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({ canvas, viewport }).promise;
          items.push({
            number,
            turn: 0,
            thumb: canvas.toDataURL("image/jpeg", 0.8),
          });
          page.cleanup();
        }
        if (!disposed) load(items);
      } finally {
        await task.destroy();
      }
    }
    read().catch((e) => fail(String(e)));
    return () => {
      disposed = true;
    };
  }, [file]);
  return initial ? (
    <Board file={file} apply={apply} initial={initial} />
  ) : (
    <p>{error || "Preparing page thumbnails…"}</p>
  );
}
function Board({
  file,
  initial,
  apply,
}: {
  file: File;
  initial: Sheet[];
  apply: (b: Blob) => void;
}) {
  const hist = useHistory(initial),
    items = hist.value;
  const [editing, setEdit] = useState<{
      canvas: HTMLCanvasElement;
      i: number;
    }>(),
    [status, note] = useState(""),
    [busy, work] = useState(false);
  function move(i: number, to: number) {
    if (to < 0 || to >= items.length || i === to) return;
    const next = [...items];
    next.splice(to, 0, ...next.splice(i, 1));
    hist.push(next);
  }
  async function action(cb: () => Promise<void>) {
    work(true);
    note("");
    try {
      await cb();
    } catch (e) {
      note(String(e));
    } finally {
      work(false);
    }
  }
  async function annotate(item: Sheet, i: number) {
    const c = (await previewPage(file, item.number)).canvas;
    if (item.mark) {
      const img = await createImageBitmap(item.mark);
      c.getContext("2d")!.drawImage(img, 0, 0);
      img.close();
    }
    setEdit({ canvas: c, i });
  }
  async function finish() {
    const pdf = await PDFDocument.load(await file.arrayBuffer());
    const out = await PDFDocument.create();
    for (const item of items) {
      const original = pdf.getPage(item.number - 1);
      if (item.mark) {
        const { width, height } = original.getSize();
        const dims: [number, number] =
          original.getRotation().angle % 180
            ? [height, width]
            : [width, height];
        const page = out.addPage(dims);
        page.drawImage(await out.embedPng(await item.mark.arrayBuffer()), {
          width: dims[0],
          height: dims[1],
        });
        page.setRotation(degrees(item.turn));
      } else {
        const [page] = await out.copyPages(pdf, [item.number - 1]);
        page.setRotation(degrees((page.getRotation().angle + item.turn) % 360));
        out.addPage(page);
      }
    }
    apply(
      new Blob([new Uint8Array(await out.save())], { type: "application/pdf" }),
    );
  }
  if (editing)
    return (
      <>
        <div className="line">
          <button onClick={() => setEdit(undefined)}>Back to pages</button>
          <p>Annotate before page rotation</p>
        </div>
        <Studio
          file={file}
          source={editing.canvas}
          apply={(mark) =>
            action(async () => {
              const img = await createImageBitmap(mark);
              const c = document.createElement("canvas");
              c.width = 140;
              c.height = (140 * img.height) / img.width;
              c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
              img.close();
              hist.push(
                items.map((x, i) =>
                  i === editing.i ? { ...x, mark, thumb: c.toDataURL() } : x,
                ),
              );
              setEdit(undefined);
            })
          }
        />
        <small>{status}</small>
      </>
    );
  return (
    <>
      <div className="editbar">
        {hist.buttons}
        <p>Drag pages to reorder. Click a page to add text, draw or sign.</p>
      </div>
      <div className="pageGrid">
        {items.map((item, i) => (
          <div
            className="sheet"
            key={item.number}
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData("application/x-page", String(i))
            }
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const from = e.dataTransfer.getData("application/x-page");
              if (from) move(Number(from), i);
            }}
          >
            <button
              disabled={busy}
              aria-label={"Annotate page " + item.number}
              onClick={() => action(() => annotate(item, i))}
            >
              <img
                draggable={false}
                src={item.thumb}
                alt=""
                style={{ transform: "rotate(" + item.turn + "deg)" }}
              />
            </button>
            <code>
              Page {item.number}
              {item.mark ? " · Edited" : ""}
            </code>
            <div className="row">
              <button
                title="Move earlier"
                disabled={!i}
                onClick={() => move(i, i - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                title="Move later"
                disabled={i === items.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ChevronRight />
              </button>
              <button
                title="Rotate page"
                onClick={() =>
                  hist.push(
                    items.map((x) =>
                      x === item ? { ...x, turn: (x.turn + 90) % 360 } : x,
                    ),
                  )
                }
              >
                <RotateCw />
              </button>
              <button
                title="Delete page"
                disabled={items.length === 1}
                onClick={() => hist.push(items.filter((x) => x !== item))}
              >
                <Trash2 />
              </button>
            </div>
          </div>
        ))}
      </div>
      <p>
        Annotated pages become images. Forms, links and digital signatures may
        be lost. Keep the original.
      </p>
      <div className="line">
        <small>{status}</small>
        <button
          className="primary"
          disabled={busy}
          onClick={() => action(finish)}
        >
          Use edited PDF
        </button>
      </div>
    </>
  );
}
