import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronsLeftRight } from "lucide-react";
import type { Source } from "./engine";
export function Stack() {
  return (
    <svg className="stack" viewBox="0 0 260 178" aria-hidden>
      <defs>
        <linearGradient id="top" x2=".75" y2="1">
          <stop stopColor="#efffa3" />
          <stop offset="1" stopColor="#b5eb28" />
        </linearGradient>
        <linearGradient id="edge">
          <stop stopColor="#617b1b" />
          <stop offset=".5" stopColor="#adce43" />
          <stop offset=".51" stopColor="#739821" />
          <stop offset="1" stopColor="#344508" />
        </linearGradient>
        <linearGradient id="glass" x2=".8" y2="1">
          <stop stopColor="#73776a" />
          <stop offset="1" stopColor="#20221e" />
        </linearGradient>
      </defs>
      <g stroke="#898f79" opacity=".55" strokeDasharray="3 5">
        <path d="M8 85l178 89M252 85L74 174M8 122L210 21M252 122L50 21" />
      </g>
      {[57, 31, 0].map((y) => (
        <g key={y} transform={"translate(0 " + y + ")"} strokeLinejoin="round">
          <path
            d="M48 56V66Q48 70 54 73L121 107Q130 111 139 107L206 73Q212 70 212 66V56Z"
            fill={y ? "#262923" : "url(#edge)"}
            stroke={y ? "#787d70" : "#caef58"}
          />
          <path
            d="M54 51L121 17Q130 13 139 17L206 51Q218 57 206 63L139 97Q130 101 121 97L54 63Q42 57 54 51Z"
            fill={y ? "url(#glass)" : "url(#top)"}
            stroke={y ? "#a2a995" : "#f0ffab"}
          />
          {y ? (
            <path d="M180 80l15 -7" stroke="#d1fa54" strokeWidth="2" />
          ) : (
            <ArrowUp
              x="104"
              y="31"
              width="52"
              height="52"
              stroke="#212915"
              strokeWidth="3"
              transform="translate(130 57) scale(1.25 .82) translate(-130 -57)"
            />
          )}
        </g>
      ))}
    </svg>
  );
}
export function Compare({ src, url }: { src: string; url: string }) {
  const [pos, set] = useState(50);
  return (
    <div className="compare">
      <img src={src} />
      <img style={{ clipPath: "inset(0 0 0 " + pos + "%)" }} src={url} />
      <span style={{ left: pos + "%" }}>
        <ChevronsLeftRight />
      </span>
      <input
        aria-label="Compare"
        type="range"
        value={pos}
        onChange={(e) => set(+e.target.value)}
      />
      <b>Before</b>
      <b>After</b>
    </div>
  );
}
export function Wave({ src }: { src: Source }) {
  const player = useRef<HTMLAudioElement>(null);
  const [bars, set] = useState<number[]>([]);
  const [time, seek] = useState(0);
  useEffect(() => {
    const ctx = new AudioContext();
    src.file
      .arrayBuffer()
      .then((data) => ctx.decodeAudioData(data))
      .then((buf) => {
        const samples = buf.getChannelData(0),
          step = Math.ceil(samples.length / 96);
        set(
          Array.from({ length: 96 }, (_, i) => {
            let peak = 0;
            for (
              let j = i * step;
              j < Math.min(samples.length, (i + 1) * step);
              j += 4
            )
              peak = Math.max(peak, Math.abs(samples[j]));
            return peak;
          }),
        );
      })
      .catch(() => set([]))
      .finally(() => ctx.close());
  }, [src]);
  return (
    <>
      <div
        className="wave"
        onClick={(e) => {
          const el = player.current!;
          if (isFinite(el.duration))
            el.currentTime =
              (el.duration *
                (e.clientX - e.currentTarget.getBoundingClientRect().left)) /
              e.currentTarget.clientWidth;
        }}
      >
        {bars.map((v, i) => (
          <i
            key={i}
            style={{
              height: 3 + v * 94 + "%",
              opacity: i / 96 < time ? 1 : 0.5,
            }}
          />
        ))}
      </div>
      <audio
        controls
        ref={player}
        src={src.url}
        onTimeUpdate={(e) =>
          seek(e.currentTarget.currentTime / e.currentTarget.duration)
        }
      />
    </>
  );
}
export function PageViewer({ file }: { file: Blob }) {
  const [num, turn] = useState(1),
    [count, total] = useState(0),
    [error, fail] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stale = false;
    import("./pdf")
      .then((pdf) => pdf.previewPage(file, num))
      .then(({ canvas, count }) => {
        if (stale) return;
        total(count);
        ref.current?.replaceChildren(canvas);
      })
      .catch(() => {
        if (!stale) fail(true);
      });
    return () => {
      stale = true;
    };
  }, [file, num]);
  return (
    <div className="pages">
      <div ref={ref}>{error ? "Preview unavailable" : "Rendering PDF…"}</div>
      <div className="row">
        <button disabled={num <= 1} onClick={() => turn(num - 1)}>
          Previous
        </button>
        <code>
          {num} / {count || "…"}
        </code>
        <button disabled={num >= count} onClick={() => turn(num + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
