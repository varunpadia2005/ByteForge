import { useState } from "react";
import { defaults, images, documents, video, type Options } from "./engine";
import { Copy, Download, Trash2 } from "lucide-react";

type Recipe = { name: string; options: Options };
function validate(value: Recipe): Recipe {
  if (typeof value?.name !== "string" || !value.name.trim() || !value.options)
    throw Error("Invalid workflow");
  const options = { ...defaults };
  for (const [key, defaultValue] of Object.entries(defaults)) {
    const x = value.options[key as keyof Options] ?? defaultValue;
    if (
      typeof x !== typeof defaultValue ||
      (typeof x === "number" &&
        (!Number.isFinite(x) || x < 0 || x > 10000000)) ||
      (typeof x === "string" && x.length > 1000)
    )
      throw Error("Invalid setting: " + key);
    Object.assign(options, { [key]: x });
  }
  if (
    !["", ...documents, ...video].includes(options.format) ||
    options.q < 1 ||
    options.q > 100
  )
    throw Error("Unsupported workflow settings");
  return { name: value.name.trim().slice(0, 60), options };
}
function library() {
  try {
    const saved = localStorage.getItem("recipes");
    if (saved) return JSON.parse(saved).map(validate) as Recipe[];
    if (localStorage.workflow)
      return [
        validate({
          name: "My saved settings",
          options: JSON.parse(localStorage.workflow),
        }),
      ];
  } catch {}
  return [];
}
export function outputName(name: string, pattern: string, index: number) {
  const stem = name.replace(/\.[^.]+$/, "");
  return (
    (pattern.trim() || "{name}-forged")
      .replace(/\{name\}|\{n\}/g, (m) =>
        m === "{n}" ? String(index + 1).padStart(3, "0") : stem,
      )
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .slice(0, 160) || "output"
  );
}
export default function Workflows({
  current,
  apply,
  count,
}: {
  current: Options;
  apply: (o: Options, run: boolean) => void;
  count: number;
}) {
  const [list, update] = useState(library),
    [name, title] = useState(""),
    [draft, set] = useState(current),
    [message, note] = useState("");
  const image = images.includes(draft.format) || !draft.format;
  function save(next: Recipe[]) {
    try {
      localStorage.setItem("recipes", JSON.stringify(next));
      update(next);
      note("Saved on this device");
    } catch {
      note("Storage full. Export a backup before deleting workflows.");
    }
  }
  const patch = (p: Partial<Options>) => set({ ...draft, ...p });
  function load(r: Recipe) {
    title(r.name);
    set(r.options);
    note("");
  }
  return (
    <div className="recipes">
      <section>
        <h3>Library</h3>
        <button onClick={() => load({ name: "", options: current })}>
          Current settings
        </button>
        <button
          onClick={() =>
            load({
              name: "Story",
              options: {
                ...defaults,
                w: 1080,
                h: 1920,
                fit: "Crop",
                format: "JPG",
                pattern: "story-{n}",
              },
            })
          }
        >
          Story · 9:16
        </button>
        <button
          onClick={() =>
            load({
              name: "Web pack",
              options: {
                ...defaults,
                format: "WebP",
                target: true,
                limit: 100,
                shrink: true,
                pattern: "web-{n}",
              },
            })
          }
        >
          Web pack · 100 KB
        </button>
        {list.map((r, i) => (
          <div className="row" key={i}>
            <button onClick={() => load(r)}>
              <b>{r.name}</b>
            </button>
            <button
              title="Duplicate"
              onClick={() =>
                load({ ...r, name: r.name.slice(0, 54) + " copy" })
              }
            >
              <Copy />
            </button>
            <button
              title="Delete workflow"
              onClick={() => save(list.filter((x) => x !== r))}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <label>
          Import JSON
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              try {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 65536) throw Error("Workflow too large");
                load(validate(JSON.parse(await file.text())));
                note("Imported. Review settings and save to keep.");
              } catch {
                note("Cannot import this workflow.");
              } finally {
                e.target.value = "";
              }
            }}
          />
        </label>
      </section>
      <section>
        <input
          aria-label="Workflow name"
          type="text"
          placeholder="Workflow name"
          maxLength={60}
          value={name}
          onChange={(e) => title(e.target.value)}
        />
        {image ? (
          <>
            <h4>01 · Resize images</h4>
            <div className="fields">
              {(["w", "h"] as const).map((k) => (
                <label key={k}>
                  {k === "w" ? "Width" : "Height"}
                  <input
                    type="number"
                    min="1"
                    placeholder="Auto"
                    value={draft[k] || ""}
                    onChange={(e) => patch({ [k]: +e.target.value })}
                  />
                </label>
              ))}
              <select
                aria-label="Fit"
                value={draft.fit}
                onChange={(e) => patch({ fit: e.target.value })}
              >
                {["Crop", "Stretch", "Contain"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            <h4>02 · Watermark</h4>
            <input
              aria-label="Watermark"
              type="text"
              maxLength={100}
              placeholder="Optional text · bottom right"
              value={draft.watermark}
              onChange={(e) => patch({ watermark: e.target.value })}
            />
            <h4>03 · Encode and size</h4>
            <div className="fields">
              <label>
                Format
                <select
                  value={draft.format}
                  onChange={(e) => patch({ format: e.target.value })}
                >
                  <option value="">Auto</option>
                  {images.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label>
                Quality
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={draft.q}
                  onChange={(e) => patch({ q: +e.target.value })}
                />
              </label>
              <label>
                {draft.mode} KB
                <input
                  type="number"
                  min={1}
                  placeholder="Off"
                  value={draft.target ? draft.limit : ""}
                  onChange={(e) =>
                    patch({
                      target: +e.target.value > 0,
                      limit: +e.target.value,
                    })
                  }
                />
              </label>
            </div>
          </>
        ) : (
          <p>
            Saved output settings · {draft.format}. Adjust media or document
            controls in the workspace before saving.
          </p>
        )}
        <h4>File naming</h4>
        <input
          aria-label="Filename pattern"
          type="text"
          placeholder="{name}-forged"
          value={draft.pattern}
          onChange={(e) => patch({ pattern: e.target.value })}
        />
        <p>
          Use {"{name}"} and {"{n}"} for numbering. Preview ·{" "}
          {outputName("sample.png", draft.pattern, 0)}
        </p>
        <div className="editbar">
          <button
            disabled={!name.trim()}
            onClick={() => {
              try {
                const r = validate({ name, options: draft });
                save([...list.filter((item) => item.name !== r.name), r]);
              } catch (e) {
                note(String(e));
              }
            }}
          >
            {list.some((r) => r.name === name.trim())
              ? "Update workflow"
              : "Save workflow"}
          </button>
          <button
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob(
                  [
                    JSON.stringify({
                      name: name || "Workflow",
                      options: draft,
                    }),
                  ],
                  { type: "application/json" },
                ),
              );
              a.download = "workflow.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 10000);
            }}
          >
            <Download />
            Export
          </button>
          <button onClick={() => apply(draft, false)}>Apply</button>
          <button
            className="primary"
            disabled={!count}
            onClick={() => apply(draft, true)}
          >
            Run on {count}
          </button>
        </div>
        <p role="status">{message}</p>
      </section>
    </div>
  );
}
