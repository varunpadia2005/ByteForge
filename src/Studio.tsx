import { useState, useRef, useEffect, type PointerEvent } from "react";
import {
  Undo2,
  Redo2,
  RotateCw,
  FlipHorizontal,
  Crop,
  Pencil,
  Type,
  Square,
  SlidersHorizontal,
} from "lucide-react";
import "./studio.css";

export function useHistory<T>(initial: T) {
  const [past, save] = useState([initial]),
    [at, go] = useState(0);
  return {
    value: past[at],
    push: (v: T) => {
      save([...past.slice(0, at + 1), v]);
      go(at + 1);
    },
    buttons: (
      <>
        <button title="Undo" disabled={!at} onClick={() => go(at - 1)}>
          <Undo2 />
        </button>
        <button
          title="Redo"
          disabled={at === past.length - 1}
          onClick={() => go(at + 1)}
        >
          <Redo2 />
        </button>
      </>
    ),
  };
}
type Point = { x: number; y: number };
type Op = {
  mode: string;
  points: Point[];
  color: string;
  text: string;
  size: number;
  mask?: HTMLCanvasElement;
};
export function render(source: HTMLCanvasElement, ops: Op[]) {
  let c = document.createElement("canvas");
  c.width = source.width;
  c.height = source.height;
  c.getContext("2d")!.drawImage(source, 0, 0);
  for (const { mode, points, color, text, size, mask } of ops) {
    const ctx = c.getContext("2d")!;
    if (mask) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(mask, 0, 0, c.width, c.height);
      if (color) {
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, c.width, c.height);
      }
      ctx.restore();
      continue;
    }
    if (mode === "Rotate" || mode === "Flip" || mode === "Adjust") {
      const out = document.createElement("canvas");
      out.width = mode === "Rotate" ? c.height : c.width;
      out.height = mode === "Rotate" ? c.width : c.height;
      const g = out.getContext("2d")!;
      if (mode === "Rotate") {
        g.translate(out.width, 0);
        g.rotate(Math.PI / 2);
      }
      if (mode === "Flip") {
        g.translate(c.width, 0);
        g.scale(-1, 1);
      }
      if (mode === "Adjust") g.filter = text;
      g.drawImage(c, 0, 0);
      c = out;
      continue;
    }
    const first = points[0],
      end = points[points.length - 1];
    const x = Math.min(first.x, end.x),
      y = Math.min(first.y, end.y),
      w = Math.abs(first.x - end.x),
      h = Math.abs(first.y - end.y);
    if (mode === "Crop") {
      if (!w || !h) continue;
      const out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      out.getContext("2d")!.drawImage(c, x, y, w, h, 0, 0, w, h);
      c = out;
      continue;
    }
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, size / 9);
    if (mode === "Draw") {
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      points.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.stroke();
    } else if (mode === "Text") {
      ctx.font = "bold " + size + "px sans-serif";
      ctx.textBaseline = "top";
      ctx.fillText(text, first.x, first.y);
    } else if (mode === "Cover") ctx.fillRect(x, y, w, h);
    ctx.restore();
  }
  return c;
}
export function toPng(c: HTMLCanvasElement) {
  return new Promise<Blob>((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(Error("Image too large"))), "image/png"),
  );
}
export function Studio({
  file,
  apply,
  source,
}: {
  file: File;
  apply: (blob: Blob) => void;
  source?: HTMLCanvasElement;
}) {
  const [base, load] = useState(source),
    [mode, choose] = useState(source ? "Draw" : "Crop"),
    [color, ink] = useState("#087363"),
    [text, write] = useState("ByteForge"),
    [size, scale] = useState(5),
    [ratio, lock] = useState(0),
    [error, fail] = useState(""),
    [drag, trace] = useState<Point[]>([]),
    [adjust, change] = useState([100, 100, 100]);
  const hist = useHistory<Op[]>([]);
  const [working, work] = useState(false),
    [transparent, clear] = useState(true);
  async function remove() {
    work(true);
    fail("");
    try {
      const mask = await (
        await import("./portrait")
      ).portraitMask(canvas.current!);
      hist.push([
        ...hist.value,
        { ...op("Portrait"), mask, color: transparent ? "" : color },
      ]);
    } catch (e) {
      fail(String(e));
    } finally {
      work(false);
    }
  }
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (source) return;
    let stopped = false;
    createImageBitmap(file)
      .then((img) => {
        try {
          if (stopped) return;
          if (
            img.width * img.height > 32000000 ||
            Math.max(img.width, img.height) > 16384
          )
            throw Error("Resize to 32 MP or smaller before editing.");
          const c = document.createElement("canvas");
          c.width = img.width;
          c.height = img.height;
          c.getContext("2d")!.drawImage(img, 0, 0);
          load(c);
        } finally {
          img.close();
        }
      })
      .catch((e) => fail(String(e)));
    return () => {
      stopped = true;
    };
  }, [file, source]);
  const filter =
    "brightness(" +
    adjust[0] +
    "%) contrast(" +
    adjust[1] +
    "%) saturate(" +
    adjust[2] +
    "%)";
  useEffect(() => {
    if (!base) return;
    const c = canvas.current!,
      out = render(base, hist.value);
    c.width = out.width;
    c.height = out.height;
    c.getContext("2d")!.drawImage(out, 0, 0);
  }, [base, hist.value]);
  function op(tool = mode, points = drag): Op {
    return {
      mode: tool,
      color,
      text: tool === "Adjust" ? filter : text,
      points,
      size: Math.max(
        5,
        Math.round(((canvas.current?.width || 1000) * size) / 100),
      ),
    };
  }
  function commit(tool: string, points: Point[] = []) {
    hist.push([...hist.value, op(tool, points)]);
    change([100, 100, 100]);
    trace([]);
  }
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      r = c.getBoundingClientRect();
    return {
      x: Math.max(
        0,
        Math.min(c.width, Math.round(((e.clientX - r.x) * c.width) / r.width)),
      ),
      y: Math.max(
        0,
        Math.min(
          c.height,
          Math.round(((e.clientY - r.y) * c.height) / r.height),
        ),
      ),
    };
  }
  function extend(p: Point) {
    const a = drag[0];
    if (mode === "Crop" && ratio) {
      const w = Math.floor(
        Math.min(Math.abs(p.x - a.x), Math.abs(p.y - a.y) * ratio),
      );
      p = {
        x: a.x + Math.sign(p.x - a.x) * w,
        y: a.y + Math.sign(p.y - a.y) * Math.round(w / ratio),
      };
    }
    return mode === "Draw" ? [...drag, p] : [a, p];
  }
  const c = canvas.current;
  const a = drag[0],
    z = drag[drag.length - 1];
  return (
    <div className="studio">
      <div className="editbar" inert={working}>
        {hist.buttons}
        {!source && (
          <>
            <button
              className={mode === "Portrait" ? "current" : ""}
              onClick={() => choose("Portrait")}
            >
              Portrait AI
            </button>
            <button title="Rotate clockwise" onClick={() => commit("Rotate")}>
              <RotateCw />
            </button>
            <button title="Flip horizontal" onClick={() => commit("Flip")}>
              <FlipHorizontal />
            </button>
          </>
        )}
        {[
          [Crop, "Crop"],
          [Pencil, "Draw"],
          [Type, "Text"],
          [Square, "Cover"],
          [SlidersHorizontal, "Adjust"],
        ].map(([Icon, label]: any) =>
          source && ["Crop", "Adjust"].includes(label) ? null : (
            <button
              key={label}
              className={mode === label ? "current" : ""}
              onClick={() => choose(label)}
            >
              <Icon />
              {label}
            </button>
          ),
        )}
      </div>
      <div className="artboard">
        <div className="surface">
          <canvas
            ref={canvas}
            style={{ filter: mode === "Adjust" ? filter : "none" }}
            onPointerDown={(e) => {
              if (!base || mode === "Adjust" || mode === "Portrait") return;
              if (mode === "Text") {
                commit(mode, [point(e)]);
                return;
              }
              e.currentTarget.setPointerCapture(e.pointerId);
              trace([point(e)]);
            }}
            onPointerMove={(e) => {
              if (drag.length && e.currentTarget.hasPointerCapture(e.pointerId))
                trace(extend(point(e)));
            }}
            onPointerCancel={() => trace([])}
            onPointerUp={(e) => {
              if (!drag.length) return;
              const pts = extend(point(e));
              commit(mode, pts);
            }}
          />
          {c && a && (
            <svg viewBox={"0 0 " + c.width + " " + c.height}>
              {mode === "Draw" ? (
                <polyline
                  stroke={color}
                  strokeWidth={Math.max(1, op().size / 9)}
                  fill="none"
                  points={drag.map((p) => p.x + "," + p.y).join(" ")}
                />
              ) : (
                <rect
                  x={Math.min(a.x, z.x)}
                  y={Math.min(a.y, z.y)}
                  width={Math.abs(a.x - z.x)}
                  height={Math.abs(a.y - z.y)}
                  stroke={mode === "Crop" ? "white" : color}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  fill={mode === "Crop" ? "#00403555" : color}
                />
              )}
            </svg>
          )}
        </div>
      </div>
      <div className="editbar">
        {mode === "Portrait" ? (
          <>
            <label>
              <input
                type="checkbox"
                checked={transparent}
                onChange={() => clear(!transparent)}
              />{" "}
              Transparent
            </label>
            {!transparent && (
              <input
                type="color"
                aria-label="Backdrop"
                value={color}
                onChange={(e) => ink(e.target.value)}
              />
            )}
            <p>People only · Runs locally · Export PNG for transparency</p>
            <button disabled={working || !base} onClick={remove}>
              {working ? "Detecting person…" : "Remove background"}
            </button>
          </>
        ) : mode === "Crop" ? (
          <>
            <select
              aria-label="Aspect ratio"
              value={ratio}
              onChange={(e) => lock(+e.target.value)}
            >
              <option value={0}>Free crop</option>
              <option value={1}>Square</option>
              <option value={16 / 9}>16:9</option>
              <option value={9 / 16}>9:16</option>
              <option value={4 / 5}>4:5</option>
            </select>
            <p>Drag a rectangle to crop. Undo to try again.</p>
          </>
        ) : mode === "Adjust" ? (
          <>
            {["Brightness", "Contrast", "Saturation"].map((label, i) => (
              <label key={label}>
                {label} {adjust[i]}%
                <input
                  type="range"
                  min="0"
                  max="200"
                  value={adjust[i]}
                  onChange={(e) =>
                    change(
                      adjust.map((n, j) => (i === j ? +e.target.value : n)),
                    )
                  }
                />
              </label>
            ))}
            <button onClick={() => commit("Adjust")}>Apply adjustments</button>
          </>
        ) : (
          <>
            <input
              aria-label="Ink"
              type="color"
              value={color}
              onChange={(e) => ink(e.target.value)}
            />
            {mode === "Text" && (
              <input
                aria-label="Caption"
                type="text"
                value={text}
                onChange={(e) => write(e.target.value)}
              />
            )}
            {mode !== "Cover" && (
              <label>
                Size
                <input
                  type="range"
                  min="1"
                  max="18"
                  value={size}
                  onChange={(e) => scale(+e.target.value)}
                />
              </label>
            )}
            <p>
              {mode === "Text"
                ? "Click to place text"
                : mode === "Draw"
                  ? "Draw or sign with your pointer"
                  : "Drag to cover an area"}
            </p>
          </>
        )}
      </div>
      <div className="line">
        <small>{error}</small>
        <button
          className="primary"
          disabled={!base || working}
          onClick={async () => {
            try {
              const output =
                mode === "Adjust"
                  ? render(base!, [...hist.value, op("Adjust")])
                  : canvas.current!;
              apply(await toPng(output));
            } catch (e) {
              fail(String(e));
            }
          }}
        >
          {source ? "Apply to page" : "Use edited image"}
        </button>
      </div>
    </div>
  );
}
