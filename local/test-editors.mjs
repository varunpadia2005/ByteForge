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
  "color=black:s=320x180:r=30:d=9",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=440:duration=9",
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
const server = process.argv.includes("--production")
  ? null
  : await preview({ preview: { host: "127.0.0.1", port: 4195 } });
const site =
  server?.resolvedUrls.local[0] ?? "https://byteforge-five-liard.vercel.app";
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", console.error);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const open = async (path) => {
    await page.goto(site);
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
  if (!process.env.CAPTURE_ONLY) {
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
    await page
      .getByText("ByteForge-cut.mp4", { exact: true })
      .first()
      .waitFor();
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
      rms(mix.slice(0, 1000)) < mid / 5 &&
        rms(mix.slice(47000, 48000)) < mid / 5,
    );
    assert(rms(mix.slice(68000, 72000)) > mid * 1.9);
    await click("Back to edit");
    await page.getByLabel("Noise gate").selectOption("-15");
    await page.getByLabel("Normalize").check();
    await click("Preview mix");
    const gated = samples(await get("Download WAV"));
    assert(rms(gated.slice(50000)) < 0.001);
    assert(rms(gated.slice(19000, 23000)) > 0.6);
    console.log(
      "Audio passed: trim, merge, fades, gain, gate and normalization",
    );
  }
  await page.goto(site);
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    let denied = true;
    const streams = [];
    devices.getUserMedia = async (opts) => {
      const s = new MediaStream();
      if (opts.video) {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext("2d");
        const [track] = canvas.captureStream(30).getVideoTracks();
        s.addTrack(track);
        const interval = setInterval(() => {
          if (track.readyState === "ended") return clearInterval(interval);
          ctx.fillStyle = "#243256";
          ctx.fillRect(0, 0, 320, 180);
          ctx.fillStyle = "white";
          ctx.fillRect(Math.floor(performance.now() / 10) % 300, 70, 20, 40);
        }, 33);
      }
      if (opts.audio) {
        const ctx = new AudioContext();
        const dest = ctx.createMediaStreamDestination();
        const osc = ctx.createOscillator();
        osc.frequency.value = opts.video ? 350 : 680;
        osc.connect(dest);
        osc.start();
        await ctx.resume();
        s.addTrack(dest.stream.getAudioTracks()[0]);
      }
      streams.push(s);
      return s;
    };
    devices.getDisplayMedia = async (opts) => {
      if (denied) {
        denied = false;
        throw new DOMException("Declined", "NotAllowedError");
      }
      return devices.getUserMedia({ video: true, audio: !!opts.audio });
    };
    window.testStreams = streams;
  });
  async function waitForRecording() {
    try {
      await page
        .getByText("Edit recording", { exact: true })
        .waitFor({ timeout: 70000 });
    } catch (error) {
      throw Error(await page.locator("body").innerText(), { cause: error });
    }
  }
  await click("Record");
  await click("Start recording");
  await page.getByText(/Permission denied/).waitFor();
  await page.getByLabel("Include microphone").check();
  await page.getByLabel("Include shared audio when available").check();
  await click("Start recording");
  await page.getByText("Pause", { exact: true }).waitFor();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("button")).some(
      (b) => b.textContent.trim() === "Pause" && !b.disabled,
    ),
  );
  await page.waitForTimeout(800);
  await click("Pause");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await click("Resume");
  await page.waitForTimeout(1400);
  await click("Stop recording");
  await waitForRecording();
  const recorded = await get("Download recording");

  assert(samples(recorded).length > 48000);
  run(
    "-xerror",
    "-i",
    recorded,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0",
    "-fps_mode",
    "passthrough",
    "-enc_time_base:v",
    "1:1000",
    "-f",
    "null",
    "-",
  );
  assert(await page.evaluate(() => window.testStreams.every((s) => !s.active)));
  await click("Edit recording");
  await page.getByText("Render timeline").waitFor();
  await click("Render timeline");
  await page.waitForFunction(
    () =>
      !document.querySelector(".cutControls") ||
      !document.querySelector(".cutControls").inert,
    null,
    { timeout: 60000 },
  );
  if (!(await page.getByText("Download MP4").count()))
    throw Error(await page.locator("article").innerText());
  assert(samples(await get("Download MP4")).length > 40000);
  await page.keyboard.press("Escape");
  await click("Record");
  await click("Microphone");
  await click("Start recording");
  await page.getByText("Pause", { exact: true }).waitFor();
  await page.waitForTimeout(1250);
  await click("Stop recording");
  await waitForRecording();
  assert(samples(await get("Download recording")).length > 35000);
  await click("Edit recording");
  await page.getByText("Preview mix").waitFor();
  await page.keyboard.press("Escape");
  await click("Record");
  await click("Webcam");
  await click("Start recording");
  await page.getByText("Pause", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.evaluate(() =>
    window.testStreams
      .at(-1)
      .getVideoTracks()[0]
      .dispatchEvent(new Event("ended")),
  );
  await waitForRecording();
  const webcam = await get("Download recording");
  run(
    "-xerror",
    "-i",
    webcam,
    "-map",
    "0:v:0",
    "-enc_time_base:v",
    "1:1000",
    "-f",
    "null",
    "-",
  );
  assert(await page.evaluate(() => window.testStreams.every((s) => !s.active)));
  console.log(
    "Capture passed: denial, pause and resume, screen and mic mix, browser stop, webcam, WAV, both editors, track cleanup",
  );
  await page.reload();
  await page.locator(".drop").hover();
  await page.waitForTimeout(700);
  assert.notEqual(
    await page
      .locator(".stack")
      .evaluate((el) => getComputedStyle(el).transform),
    "none",
  );
  await page.getByTitle("Settings").click();
  await page.getByLabel("Reduce animations").check();
  await page.reload();
  await page.waitForSelector(".app.quiet");
  assert.equal(
    await page
      .locator(".stack>g")
      .last()
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await page.getByTitle("Settings").click();
  await page.getByLabel("Reduce animations").uncheck();
  await page.keyboard.press("Escape");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".drop").hover();
  assert.equal(
    await page
      .locator(".stack")
      .evaluate((el) => getComputedStyle(el).transform),
    "none",
  );
  for (const [file, editor, ready] of [
    ["dist/first.mp4", "Edit video", "Render timeline"],
    ["dist/song.wav", "Edit audio", "Preview mix"],
  ]) {
    await open(file);
    await click(editor);
    await page.getByText(ready).waitFor();
    assert(
      await page
        .locator("article")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "Overflow in " + editor,
    );
  }
  console.log(
    "Motion, reduced motion, preference persistence, mobile editors passed",
  );
} finally {
  await browser?.close();
  await server?.close();
}
