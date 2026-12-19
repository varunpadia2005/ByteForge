import { useState, useRef, useEffect } from "react";
import { Copy, ScanSearch } from "lucide-react";
import type { Clip } from "./cut";

const angles = [
  [
    /\b(recipe|cooking|pasta|cake|bake|pizza|food|dinner|chicken|coffee)\b/i,
    "Food",
    "Would you try this at home?",
    "Who would you share this with?",
    "Save this for your next kitchen experiment.",
  ],
  [
    /\b(gameplay|gaming|minecraft|fortnite|clutch|match|game|goal|score)\b/i,
    "Highlights",
    "What would you do here?",
    "Which moment changed the game?",
    "Watch it once for the action and again for the timing.",
  ],
  [
    /\b(travel|hike|beach|ocean|mountain|sunset|road trip|waterfall|landscape)\b/i,
    "Travel",
    "Would you go here?",
    "Where should we go next?",
    "Save this view for your next trip.",
  ],
  [
    /\b(tutorial|how to|tips?|trick|guide|coding|python|javascript|diy|build)\b/i,
    "Tutorial",
    "Have you tried this?",
    "Which step would you like to see in more detail?",
    "Save this so you can follow along at your own pace.",
  ],
  [
    /\b(dog|cat|puppy|kitten|pet|retriever|husky)\b/i,
    "Pets",
    "Did you catch that?",
    "Does your pet do this too?",
    "Send this to the pet person in your life.",
  ],
  [
    /\b(dance|guitar|piano|music|song|cover|drums|remix)\b/i,
    "Music",
    "Would you replay this?",
    "What should the next track be?",
    "Turn up the sound and listen for the beat.",
  ],
] as const;
function draft(
  topic: string,
  lines: string[],
  seconds: number,
  platform: string,
) {
  const subject = topic.trim().replace(/\s+/g, " ");
  const [, category, question, comment, takeaway] = angles.find(([pattern]) =>
    pattern.test(subject),
  ) ?? [
    null,
    "",
    "Did you catch that?",
    "Which detail caught your eye first?",
    "What would you like to see more of?",
  ];
  const length = Math.max(1, Math.round(seconds));
  const titles = [
    subject,
    subject.replace(/[.?!]+$/, "") +
      " in " +
      length +
      (length === 1 ? " second" : " seconds"),
    question + " " + subject,
  ].map((t) =>
    t.length <= 100 ? t : t.slice(0, 97).replace(/\s+\S*$/, "") + "…",
  );
  const terms = subject.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
  const keywords = terms
    .filter(
      (x) =>
        x.length >= 3 &&
        !/^(the|and|for|but|how|are|was|from|with|this|that|you|your|our|what|when|can|why|into|shorts|video|not|out|has|have|its|just|here|than|his|her)$/i.test(
          x,
        ),
    )
    .slice(0, 4);
  const tags = [
    ...new Set(
      [
        ...keywords.map((word) => word[0].toUpperCase() + word.slice(1)),
        category,
        platform,
      ].filter(Boolean),
    ),
  ]
    .map((w) => "#" + w)
    .join(" ");
  const details = lines
    .filter((line) => line.toLowerCase() !== subject.toLowerCase())
    .slice(0, 3);
  const description = [subject, ...details, takeaway].join("\n\n");
  return { title: titles[0], titles, description, tags, comment };
}
type Props = { url: string; clips: Clip[]; seconds: number };
export default function Publish({ url, clips, seconds }: Props) {
  const lines = [
    ...new Set(clips.map((c) => c.caption.trim()).filter(Boolean)),
  ];
  const file = clips[0].source.file.name
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  const generic =
    /^(screen|webcam|recording|video|clip|img|dsc|mov|untitled|byteforge|vid|export|download|\d+)(\s|$)/i.test(
      file,
    );
  const [topic, change] = useState(lines[0] || (generic ? "" : file));
  const [platform, channel] = useState("Shorts");
  const [post, set] = useState(() => draft(topic, lines, seconds, platform));
  const [notice, note] = useState(""),
    [pending, working] = useState(false);
  const [suggestions, show] = useState<string[]>([]);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  function generate(text: string, target = platform) {
    change(text);
    set(draft(text, lines, seconds, target));
    note("");
  }
  async function analyse() {
    const ac = new AbortController();
    task.current = ac;
    working(true);
    note("Opening scanner…");
    try {
      const module = await import("./clipTopics");
      ac.signal.throwIfAborted();
      const found = await module.topics(url, ac.signal, note);
      show(found.suggestions);
      note(
        (found.visual ? "" : "Subject model unavailable. ") +
          (found.text ? "" : "Text recognition unavailable. ") +
          (found.suggestions.length
            ? "Check these suggestions. Select one to draft new copy."
            : "No clear matches. Add a subject above."),
      );
    } catch {
      note(
        ac.signal.aborted
          ? "Scan stopped."
          : "Could not scan this clip. Enter the subject above.",
      );
    } finally {
      working(false);
    }
  }
  const message = [
    post.title,
    post.description,
    post.tags,
    "Pinned comment\n" + post.comment,
  ].join("\n\n");
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      note("Copied to clipboard.");
    } catch {
      note("Clipboard unavailable. Select the text or save a TXT file.");
    }
  }
  function save() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([message], { type: "text/plain" }));
    a.download = "ByteForge-post.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return (
    <section className="postKit">
      <div className="line">
        <h3>Post details</h3>
        <select
          aria-label="Platform"
          value={platform}
          onChange={(e) => {
            channel(e.target.value);
            set({
              ...post,
              tags: post.tags.replace(
                new RegExp("#" + platform + "\\b", "g"),
                "#" + e.target.value,
              ),
            });
          }}
        >
          <option value="Shorts">YouTube Shorts</option>
          <option value="Reels">Instagram Reels</option>
          <option value="TikTok">TikTok</option>
        </select>
      </div>
      <p>
        Drafts use the clip captions or source title. Check the topic and edit
        before posting. Suggestions don’t measure live trends.
      </p>
      <div className="editbar">
        <input
          type="text"
          aria-label="Video topic"
          value={topic}
          placeholder="What happens in this short?"
          maxLength={140}
          onChange={(e) => change(e.target.value)}
        />
        <button onClick={() => generate(topic)} disabled={!topic.trim()}>
          Generate ideas
        </button>
        {pending ? (
          <button onClick={() => task.current?.abort()}>Stop scan</button>
        ) : (
          <button onClick={analyse}>
            <ScanSearch />
            Scan video
          </button>
        )}
      </div>
      <p>
        Scan three frames for objects and English text on this device. The
        subject model downloads from Google (18 MB).
      </p>
      {notice && <p role="status">{notice}</p>}
      <div className="editbar">
        {suggestions.map((s) => (
          <button key={s} onClick={() => generate(s)}>
            {s}
          </button>
        ))}
      </div>
      {post.title || post.titles[0] ? (
        <>
          <h4>Title ideas</h4>
          <div className="titleIdeas">
            {post.titles.map((title, i) => (
              <button
                key={i}
                aria-pressed={title === post.title}
                onClick={() => set({ ...post, title })}
              >
                {title}
              </button>
            ))}
          </div>
          {(
            [
              ["title", "Title"],
              ["description", "Description"],
              ["tags", "Hashtags"],
              ["comment", "Pinned comment"],
            ] as const
          ).map(([key, label]) => (
            <div className="copyField" key={key}>
              <label>
                {label}
                <textarea
                  aria-label={label}
                  rows={key === "description" ? 5 : 2}
                  value={post[key]}
                  onChange={(e) => set({ ...post, [key]: e.target.value })}
                />
              </label>
              <button title={"Copy " + label} onClick={() => copy(post[key])}>
                <Copy />
              </button>
            </div>
          ))}
          <div className="editbar">
            <button onClick={() => copy(message)}>Copy all</button>
            <button onClick={save}>Save post TXT</button>
          </div>
        </>
      ) : null}
    </section>
  );
}
