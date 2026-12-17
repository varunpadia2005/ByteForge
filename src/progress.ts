export type Update = {
  stage: string;
  received?: number;
  total?: number;
  speed?: number;
  eta?: number;
  height?: number;
  name?: string;
  url?: string;
  error?: string;
};
export async function progress(res: Response, show: (event: Update) => void) {
  if (!res.body || !res.headers.get("Content-Type")?.includes("ndjson"))
    throw Error("Restart the local ByteForge server to enable progress.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const event: Update = JSON.parse(line);
      if (event.error) throw Error(event.error);
      show(event);
      if (event.url && event.name) return { url: event.url, name: event.name };
    }
  }
  throw Error("The connection ended before the video was ready.");
}
