import { useEffect, useState } from "react";
import { inspect, type Options, type Source } from "./engine";
type Item = Source & { originalFile?: File };
type Snapshot = {
  files: { file: File; originalFile?: File }[];
  settings: Options;
  index: number;
  tool: string;
};
let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection)
    connection = new Promise<IDBDatabase>((ok, no) => {
      const open = indexedDB.open("byteforge-session", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("draft");
      open.onerror = () => no(open.error);
      open.onsuccess = () => ok(open.result);
    });
  return connection;
}
async function access(mode: "read" | "write" | "clear", value?: Snapshot) {
  const db = await database();
  return new Promise<Snapshot | undefined>((ok, no) => {
    const tx = db.transaction(
      "draft",
      mode === "read" ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("draft");
    const req =
      mode === "read"
        ? store.get("current")
        : mode === "clear"
          ? store.delete("current")
          : store.put(value, "current");
    tx.oncomplete = () => ok(mode === "read" ? req.result : undefined);
    tx.onabort = () => no(tx.error);
  });
}
export function useSession(
  rows: Item[],
  settings: Options,
  index: number,
  tool: string,
  restore: (items: Item[], draft: Snapshot) => void,
) {
  const [enabled, enable] = useState(localStorage.recovery === "on"),
    [loading, wait] = useState(enabled),
    [status, show] = useState("");
  useEffect(() => {
    if (!enabled) return;
    async function recover() {
      const draft = await access("read");
      if (!draft) return;
      const items: Item[] = [];
      for (const { file, originalFile } of draft.files)
        items.push({ ...(await inspect(file)), originalFile });
      restore(items, draft);
    }
    recover()
      .catch(() => {
        enable(false);
        show("Could not restore. Stored data may still exist.");
      })
      .finally(() => wait(false));
  }, []);
  useEffect(() => {
    if (!enabled || loading) return;
    let current = true;
    show("Saving…");
    const files = rows.map(({ file, originalFile }) => ({
      file,
      originalFile,
    }));
    access(files.length ? "write" : "clear", { files, settings, index, tool })
      .then(() => {
        if (current) show(files.length ? "Saved locally" : "No files saved");
      })
      .catch(() => {
        if (current) show("Save failed. Check storage space.");
      });
    return () => {
      current = false;
    };
  }, [rows, settings, index, tool, enabled, loading]);
  async function toggle(next: boolean) {
    localStorage.recovery = next ? "on" : "off";
    enable(next);
    if (!next) {
      try {
        await access("clear");
        show("Saved session deleted");
      } catch {
        show("Deletion failed. Clear site data to remove files.");
      }
    }
  }
  return { enabled, loading, status, toggle };
}
