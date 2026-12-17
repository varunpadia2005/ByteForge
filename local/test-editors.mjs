import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const ff = process.platform === "win32" ? ".venv/ffmpeg.exe" : ".venv/ffmpeg";
function run(...args) {
  return execFileSync(ff, ["-v", "error", "-y", ...args], {
    maxBuffer: 32 * 1024 * 1024,
  });
}
run(
  "-f",
  "lavfi",
  "-i",
  "color=black:s=320x180:r=30:d=3",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=440:duration=3",
  "-c:v",
  "libx264",
  "-c:a",
  "aac",
  "dist/first.mp4",
);
run(
  "-f",
  "lavfi",
  "-i",
  "color=red:s=160x120:r=25:d=1",
  "-c:v",
  "libx264",
  "dist/second.mp4",
);
run("-f", "lavfi", "-i", "sine=frequency=990:duration=4", "dist/song.wav");
const server = await preview({ preview: { host: "127.0.0.1", port: 4195 } });
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", console.error);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const open = async (path) => {
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator("input[type=file]").first().setInputFiles(path);
  };
  async function get(name) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      click(name),
    ]);
    return await download.path();
  }
  function samples(path) {
    const data = run(
      "-i",
      path,
      "-ac",
      "1",
      "-ar",
      "48000",
      "-f",
      "f32le",
      "-",
    );
    return new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
  }
  function rms(data) {
    return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
  }
  await open("dist/first.mp4");
  await click("Edit video");
  await page.getByLabel("Playhead").fill("1");
  await click("Split");
  assert.equal(await page.locator(".track button").count(), 2);
  await page.getByLabel("End (s)").fill("2");
  await page.getByPlaceholder("Optional caption").fill("BYTEFORGE");
  await page.locator(".pick input").first().setInputFiles("dist/second.mp4");
  await page.waitForFunction(
    () => document.querySelectorAll(".track button").length === 3,
  );
  await page.getByTitle("Move clip earlier").click();
  await page.locator(".pick input").last().setInputFiles("dist/song.wav");
  await page.getByLabel("Music level").fill("55");
  await page.screenshot({ path: "dist/timeline.png" });
  await click("Render timeline");
  await page.waitForFunction(
    () =>
      !document.querySelector(".cutControls") ||
      !document.querySelector(".cutControls").inert,
    null,
    { timeout: 60000 },
  );
  if (!(await page.locator("article").getByText("Download MP4").count()))
    throw Error(await page.locator("article").innerText());
  const path = await get("Download MP4");
  const data = samples(path);
  assert(Math.abs(data.length / 48000 - 3) < 0.15);
  assert(
    rms(data.slice(65000, 78000)) > 0.01,
    "Missing music over silent clip",
  );
  function frame(t) {
    return run(
      "-ss",
      String(t),
      "-i",
      path,
      "-frames:v",
      "1",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    );
  }
  assert(frame(0.4).every((v) => v < 15));
  assert(frame(1.5)[(90 * 320 + 160) * 3] > 200);
  assert(
    frame(2.5).some((v) => v > 190),
    "Missing caption",
  );
  await click("Add to queue");
  await page.getByText("ByteForge-cut.mp4", { exact: true }).first().waitFor();
  console.log(
    "Video passed: split, trim, merge, order, music over silence, caption pixels, duration, queue",
  );
  await open("dist/song.wav");
  await click("Edit audio");
  await page.getByLabel("Start (s)").fill("1");
  await page.getByLabel("End (s)").fill("2");
  await page.getByLabel("Fade in (s)").fill("0.3");
  await page.getByLabel("Fade out (s)").fill("0.3");
  await page.getByLabel("Gain", { exact: true }).fill("50");
  await page.getByLabel("Noise gate").selectOption("-40");
  await page.locator(".pick input").setInputFiles("dist/song.wav");
  await page.waitForFunction(
    () => document.querySelectorAll(".track button").length === 2,
  );
  await page.getByLabel("End (s)").fill("1");
  await page.locator("article").getByLabel("Mono", { exact: true }).check();
  await page.screenshot({ path: "dist/audio.png" });
  await click("Preview mix");
  const wav = await get("Download WAV");
  const mix = samples(wav);
  assert.equal(mix.length, 96000);
  const mid = rms(mix.slice(19000, 23000));
  assert(mid > 0.035 && mid < 0.05);
  assert(
    rms(mix.slice(0, 1000)) < mid / 5 && rms(mix.slice(47000, 48000)) < mid / 5,
  );
  assert(rms(mix.slice(68000, 72000)) > mid * 1.9);
  await click("Back to edit");
  await page.getByLabel("Noise gate").selectOption("-15");
  await page.getByLabel("Normalize").check();
  await click("Preview mix");
  const gated = samples(await get("Download WAV"));
  assert(rms(gated.slice(50000)) < 0.001);
  assert(rms(gated.slice(19000, 23000)) > 0.6);
  console.log("Audio passed: trim, merge, fades, gain, gate and normalization");
} finally {
  await browser?.close();
  await server.close();
}
