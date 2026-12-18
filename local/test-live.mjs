import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { stat } from "node:fs/promises";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
try {
  const page = await browser.newPage();
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (path.includes("/insights/") || path === "/api/video")
      console.log(path, response.status());
  });
  page.on("pageerror", console.error);
  page.on("console", (m) => console.log(m.text().slice(0, 140)));
  await page.goto(process.env.BYTEFORGE_URL || "http://localhost:5173");
  await page.getByRole("button", { name: "Video & links" }).click();
  await page
    .locator("input[type=url]")
    .fill("https://www.youtube.com/watch?v=DTi8wZ1a1TA");
  await page.locator("article input[type=checkbox]").check();
  assert.equal(await page.locator('select[name="height"]').inputValue(), "0");
  await page.evaluate(() => {
    const el = document.querySelector("article [role=status]");
    new MutationObserver(() => console.log(el.innerText)).observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  if (!process.argv.includes("--single")) {
    await page.getByRole("button", { name: "Get video + audio" }).click();
    await page.waitForSelector("progress");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByText("Cancelled", { exact: true }).waitFor();
    await page.waitForTimeout(1300);
    console.log("Cancellation passed; retrying");
  }
  const transfer = Promise.race([
    page.waitForEvent("download", { timeout: 250000 }),
    page
      .locator("article [role=status]")
      .getByText(
        /blocked|unavailable|exceeds|timed out|No downloadable|busy|incomplete|ended before/i,
      )
      .waitFor({ timeout: 250000 })
      .then(async () => {
        throw Error(await page.locator("article [role=status]").innerText());
      }),
  ]);
  transfer.catch(() => {});
  await page.getByRole("button", { name: "Get video + audio" }).click();
  await page.waitForSelector("progress", { timeout: 10000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "dist/wait.png" });
  const download = await transfer;
  const path = await download.path();
  console.log(download.suggestedFilename(), (await stat(path)).size);
  await page.screenshot({ path: "dist/ready.png" });
  assert.match(
    await page.locator("article [role=status]").innerText(),
    /1080p/,
  );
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
  assert.equal(report.readUInt32BE(16), 1920);
  assert.equal(report.readUInt32BE(20), 1080);
  const audio = execFileSync(ffmpeg, [
    "-v",
    "error",
    "-i",
    path,
    "-map",
    "0:a:0",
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
  console.log("Full video and audio decode passed at 1920x1080");
} finally {
  await browser.close();
}
