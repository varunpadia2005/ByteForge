// Explicit opt-in only. Uses the real microphone and a dedicated captured tab.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
if (!process.argv.includes("--record-mic"))
  throw Error("Pass --record-mic to use the physical microphone");
const title = "ByteForge capture " + Date.now();
const browser = await chromium.launch({
  channel: "msedge",
  headless: false,
  args: ["--auto-select-tab-capture-source-by-title=" + title],
});
const context = await browser.newContext({
  viewport: { width: 960, height: 540 },
});
const page = await context.newPage();
const origin = "http://localhost:5173";
const button = (name) => page.getByRole("button", { name, exact: true });
const click = (name) => button(name).click();
const run = (...args) =>
  execFileSync(".venv/ffmpeg.exe", ["-v", "error", "-xerror", ...args], {
    maxBuffer: 10000000,
  });
const get = async (name) => {
  const [d] = await Promise.all([page.waitForEvent("download"), click(name)]);
  return await d.path();
};
function check(file) {
  const buf = run(
    "-i",
    file,
    "-map",
    "0:a:0",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-f",
    "f32le",
    "-",
  );
  const samples = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  const rms = Math.sqrt(
    samples.reduce((a, b) => a + b * b, 0) / samples.length,
  );
  const video = run(
    "-i",
    file,
    "-map",
    "0:v:0",
    "-vf",
    "fps=5,scale=40:24",
    "-pix_fmt",
    "gray",
    "-f",
    "rawvideo",
    "-",
  );
  const frames = new Set();
  for (let i = 0; i < video.length; i += 960)
    frames.add(video.subarray(i, i + 960).toString("hex"));
  console.log({
    seconds: samples.length / 16000,
    rmsDb: 20 * Math.log10(rms),
    differentFrames: frames.size,
  });
  assert(frames.size > 5);
  return { seconds: samples.length / 16000, rms };
}
try {
  await context.grantPermissions(["microphone"], { origin });
  const source = await context.newPage();
  await source.setContent(
    "<title>" +
      title +
      "</title><style>body{background:#143158;color:white;font:48px sans-serif;padding:10%}div{background:cyan;width:120px;height:100px;animation:slide 1s linear infinite alternate}@keyframes slide{to{transform:translateX(450px)}}</style>ByteForge • Screen test<div></div>",
  );
  await page.goto(origin);
  await page.bringToFront();
  await click("Record");
  await page.getByLabel("Include microphone").check();
  await page.getByLabel("Include shared audio when available").uncheck();
  await click("Start recording");
  console.log("Waiting for tab capture");
  await button("Pause").waitFor({ timeout: 15000 });
  const tracks = await page
    .locator("article video")
    .evaluate((v) =>
      v.srcObject
        .getTracks()
        .map((t) => [
          t.kind,
          t.label,
          t.readyState,
          t.getSettings().displaySurface,
        ]),
    );
  console.log(tracks);
  assert(tracks.some((t) => t[3] === "browser"));
  assert(tracks.some((t) => t[0] === "audio" && t[2] === "live"));
  await page.waitForTimeout(5000);
  await click("Stop recording");
  await button("Edit recording").waitFor({ timeout: 70000 });
  const raw = check(await get("Download recording"));
  await click("Edit recording");
  await page.getByLabel("Start (s)").fill("0.5");
  await page.getByLabel("End (s)").fill("4");
  await page.getByPlaceholder("Optional caption").fill("ByteForge test");
  await click("Render timeline");
  await button("Download MP4").waitFor({ timeout: 120000 });
  const mp4 = await get("Download MP4");
  const result = check(mp4);
  run(
    "-i",
    mp4,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0",
    "-c",
    "copy",
    "-f",
    "null",
    "-",
  );
  assert(Math.abs(result.seconds - 3.5) < 0.15);
  assert(raw.rms > 0 && result.rms > 0, "No microphone signal");
  console.log("Hardware test passed");
} catch (e) {
  console.error(
    await page
      .locator("article")
      .innerText({ timeout: 1500 })
      .catch(() => ""),
  );
  throw e;
} finally {
  await context.close();
  await browser.close();
}
