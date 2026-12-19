export type Update = {
  stage: string;
  received?: number;
  total?: number;
  speed?: number;
  eta?: number;
  height?: number;
  formats?: string;
  name?: string;
  url?: string;
  error?: string;
};
export async function progress(res: Response, show: (event: Update) => void) {
  if (!res.body || !res.headers.get("Content-Type")?.includes("ndjson"))
    throw Error("The video service is unavailable. Please retry.");
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let file: Update | undefined;
  let received = 0;
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const event: Update & { chunk?: string; done?: boolean } =
        JSON.parse(line);
      if (event.error) throw Error(event.error);
      if (event.chunk) {
        const bytes = Uint8Array.from(atob(event.chunk), (c) =>
          c.charCodeAt(0),
        );
        received += bytes.length;
        if (
          !file?.total ||
          received > file.total ||
          received > 128 * 1024 * 1024
        )
          throw Error("Invalid transfer size.");
        parts.push(bytes);
        show({ ...file, received });
        continue;
      }
      if (event.done) {
        if (!file?.name || !received || received !== file.total)
          throw Error("Incomplete video. Retry the download.");
        const type = file.name.endsWith(".webm")
          ? "video/webm"
          : file.name.endsWith(".mkv")
            ? "video/x-matroska"
            : file.name.endsWith(".mov")
              ? "video/quicktime"
              : "video/mp4";
        const media = new File(parts, file.name, { type });
        const url = URL.createObjectURL(media);
        show({ ...file, stage: "Ready", received, url });
        return { url, name: file.name, media };
      }
      if (event.name && !event.url) file = event;
      show(event);
      if (event.url && event.name)
        return { url: event.url, name: event.name, media: undefined };
    }
  }
  throw Error("The connection ended before the video was ready.");
}
