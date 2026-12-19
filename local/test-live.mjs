import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { stat } from "node:fs/promises";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
try {
  const page = await browser.newPage();
  const direct = process.argv.includes("--direct")
    ? "https://raw.githubusercontent.com/mediaelement/mediaelement-files/master/big_buck_bunny.mp4"
    : "";
  const submit = page.getByRole("button", {
    name: direct ? "Get file" : "Get video + audio",
    exact: true,
  });
  let requests = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/video" || req.url() === direct)
      requests++;
  });
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (path.includes("/insights/") || path === "/api/video")
      console.log(path, response.status());
  });
  page.on("pageerror", console.error);
  page.on("console", (m) => console.log(m.text().slice(0, 140)));
  await page.goto(process.env.BYTEFORGE_URL || "http://localhost:5173");
  await page.getByRole("button", { name: "Video & links" }).click();
  const id = process.env.BYTEFORGE_TEST_VIDEO || "DTi8wZ1a1TA";
  assert.match(id, /^[\w-]{11}$/);
  if (direct) {
    console.log("Independent direct HTTPS file test", direct);
    await page.getByRole("button", { name: "Direct file" }).click();
    await page.locator("input[type=url]").fill(direct);
  } else {
    await page
      .locator("input[type=url]")
      .fill("https://www.youtube.com/watch?v=" + id);
    await page.locator("article input[type=checkbox]").check();
    assert.equal(await page.locator('select[name="height"]').inputValue(), "0");
  }
  await page.evaluate(() => {
    const el = document.querySelector("article [role=status]");
    new MutationObserver(() => console.log(el.innerText)).observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  if (!process.argv.includes("--single")) {
    await submit.click();
    await page.waitForSelector("progress");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByText("Cancelled", { exact: true }).waitFor();
    await page.waitForTimeout(1300);
    console.log("Cancellation passed; retrying");
  }
  const transfer = Promise.race([
    page.waitForEvent("download", { timeout: 250000 }),
    page
      .locator("article form:has(button[type=submit]) [role=status] b")
      .filter({ hasText: /^(?!Ready|Cancelled).+/ })
      .waitFor({ timeout: 250000 })
      .then(async () => {
        throw Error(await page.locator("article [role=status]").innerText());
      }),
  ]);
  transfer.catch(() => {});
  await submit.click();
  if (!direct) await page.waitForSelector("progress", { timeout: 10000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "dist/wait.png" });
  let path;
  let independentSource = false;
  try {
    const download = await transfer;
    path = await download.path();
    console.log(download.suggestedFilename(), (await stat(path)).size);
  } catch (error) {
    if (
      !process.argv.includes("--check-file-fallback") ||
      id !== "HOfdboHvshg" ||
      !String(error).includes("sign-in check")
    )
      throw error;
    console.error(
      "YouTube test failed. Testing the file handoff independently with W3C's Sintel trailer.",
    );
    process.exitCode = 2;
    independentSource = true;
    const response = await page.request.get(
      "https://media.w3.org/2010/05/sintel/trailer.mp4",
    );
    assert(response.ok());
    const trailer = await response.body();
    await page.getByLabel("Choose file for shorts").setInputFiles({
      name: "Sintel trailer.mp4",
      mimeType: "video/mp4",
      buffer: trailer,
    });
    await verifyShort(8);
  }
  if (!independentSource) {
    await page.screenshot({ path: "dist/ready.png" });
    const height = Number(
      (await page.locator("article [role=status]").innerText()).match(
        /(\d+)p ·/,
      )?.[1],
    );
    if (!direct) assert(height > 0);
    if (!direct && id === "DTi8wZ1a1TA") assert.equal(height, 1080);
    const ffmpeg =
      process.platform === "win32" ? ".venv/ffmpeg.exe" : ".venv/ffmpeg";
    execFileSync(ffmpeg, [
      "-v",
      "error",
      "-xerror",
      "-i",
      path,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-f",
      "null",
      "-",
    ]);
    const report = execFileSync(ffmpeg, [
      "-v",
      "error",
      "-i",
      path,
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "-",
    ]);
    if (!direct) assert.equal(report.readUInt32BE(20), height);
    const audio = execFileSync(ffmpeg, [
      "-v",
      "error",
      "-i",
      path,
      "-map",
      "0:a:0",
      "-t",
      "25",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-f",
      "s16le",
      "-",
    ]);
    assert(
      audio.length > 32000 && audio.some((byte) => byte !== 0),
      "Silent audio",
    );
    const again = page.waitForEvent("download");
    await page.getByText(/Save again/).click();
    assert.equal(
      (await stat(await (await again).path())).size,
      (await stat(path)).size,
    );
    console.log(
      "Full video and audio decode passed",
      report.readUInt32BE(16),
      report.readUInt32BE(20),
    );
    if (process.argv.includes("--shorts")) {
      await verifyShort(direct || id === "HOfdboHvshg" ? 8 : 1);
    }
  }
  async function verifyShort(start) {
    const ffmpeg =
      process.platform === "win32" ? ".venv/ffmpeg.exe" : ".venv/ffmpeg";
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const count = requests;
    assert(count > 0);
    if (!independentSource) await click("Make shorts from download");
    await page.locator(".moment img").first().waitFor({ timeout: 45000 });
    await page.getByLabel("Clip length", { exact: true }).fill("3");
    await page.getByLabel("Clip start", { exact: true }).fill(String(start));
    await click("Preview cut");
    await page.waitForFunction(
      (s) => document.querySelector("article video").currentTime > s + 0.2,
      start,
    );
    await click("Portrait 9:16");
    await click("Edit this clip");
    await page.getByLabel("End (s)").fill(String(start + 2.5));
    await page.getByPlaceholder("Optional caption").fill("ByteForge");
    await click("Render timeline");
    await page
      .getByText("Download MP4", { exact: true })
      .waitFor({ timeout: 120000 })
      .catch(async () => {
        throw Error(await page.locator("article").innerText());
      });
    const [edited] = await Promise.all([
      page.waitForEvent("download"),
      click("Download MP4"),
    ]);
    const output = await edited.path();
    const decode = (...args) =>
      execFileSync(ffmpeg, ["-v", "error", "-xerror", "-i", output, ...args], {
        maxBuffer: 5000000,
      });
    decode("-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-");
    const png = decode(
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "-",
    );
    assert.equal(png.readUInt32BE(16), 720);
    assert.equal(png.readUInt32BE(20), 1280);
    const sound = decode("-ac", "1", "-ar", "16000", "-f", "s16le", "-");
    assert(Math.abs(sound.length / 32000 - 2.5) < 0.1 && sound.some((v) => v));
    assert.equal(requests, count);
    console.log(
      "Edited vertical 720x1280 MP4 decoded with audio, 2.5 seconds, no second request",
    );
  }
} finally {
  await browser.close();
}
