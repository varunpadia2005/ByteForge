import { chromium } from "playwright-core";
import { preview } from "vite";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const ff = (...args) =>
  execFileSync(
    process.platform === "win32" ? ".venv/ffmpeg.exe" : ".venv/ffmpeg",
    ["-v", "error", "-y", ...args],
    { maxBuffer: 8 * 1024 * 1024 },
  );
const src = "dist/moments.mp4";
ff(
  "-f",
  "lavfi",
  "-i",
  "testsrc2=s=240x136:r=10:d=252",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=640:duration=252",
  "-vf",
  "drawbox=color=black:t=fill:enable='lt(t,90)+gt(t,145)'",
  "-c:v",
  "libx264",
  "-g",
  "10",
  "-c:a",
  "aac",
  src,
);
const server = process.argv.includes("--production")
  ? null
  : await preview({ preview: { host: "127.0.0.1", port: 4196 } });
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
try {
  const page = await browser.newPage();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  page.on("pageerror", (e) => console.log(e.message));
  await page.goto(
    server?.resolvedUrls.local[0] ?? "https://byteforge-five-liard.vercel.app/",
  );
  await click("Videos");
  await page.locator(".vidUpload input").setInputFiles(src);
  await page.locator(".moment img").first().waitFor({ timeout: 45000 });
  const top = () => page.locator(".moment b").first().innerText();
  console.log("First pick", await top());
  assert.notEqual(await top(), "0:00 – 0:30");
  await page.getByLabel("Sort moments by").selectOption("Time order");
  assert.equal(await top(), "0:00 – 0:30");
  for (const [name, len] of [
    ["1–2½ min", 90],
    ["2½–4 min", 180],
    ["Under 1 min", 30],
  ]) {
    await click(name);
    assert.equal(
      await page.getByLabel("Clip length", { exact: true }).inputValue(),
      String(len),
    );
  }
  await page.getByLabel("Sort moments by").selectOption("Most motion");
  await page.getByLabel("Clip length", { exact: true }).fill("2");
  await page.getByLabel("Clip start", { exact: true }).fill("105");
  await click("Preview cut");
  await page.waitForFunction(
    () => document.querySelector("article video").currentTime > 105.1,
  );
  await click("Landscape 16:9");
  await click("Edit this clip");
  assert.equal(await page.getByLabel("Start (s)").inputValue(), "105");
  assert.equal(await page.getByLabel("Frame format").inputValue(), "landscape");
  await page.getByPlaceholder("Optional caption").fill("Sunset hike");
  await click("Render timeline");
  await page
    .getByText("Download MP4", { exact: true })
    .waitFor({ timeout: 100000 })
    .catch(async () => {
      throw Error(await page.locator("article").innerText());
    });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click("Download MP4"),
  ]);
  const file = await download.path();
  const frame = ff(
    "-i",
    file,
    "-frames:v",
    "1",
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "-",
  );
  assert.equal(frame.readUInt32BE(16), 1280);
  assert.equal(frame.readUInt32BE(20), 720);
  const audio = ff("-i", file, "-ac", "1", "-ar", "16000", "-f", "s16le", "-");
  assert(Math.abs(audio.length / 32000 - 2) < 0.12 && audio.some((x) => x));
  console.log("Landscape MP4, trim and audio passed");
  const title = page.getByLabel("Title", { exact: true });
  assert.equal(await title.inputValue(), "Sunset hike");
  assert.match(await page.getByLabel("Hashtags").inputValue(), /#Travel/);
  await page.getByLabel("Platform").selectOption("Reels");
  await page.getByLabel("Video topic").fill("Chocolate cake");
  await click("Generate ideas");
  await page.locator(".titleIdeas button").nth(1).click();
  assert.equal(await title.inputValue(), "Chocolate cake in 2 seconds");
  await page.getByLabel("Description", { exact: true }).fill("The final layer");
  const [post] = await Promise.all([
    page.waitForEvent("download"),
    click("Save post TXT"),
  ]);
  const txt = await readFile(await post.path(), "utf8");
  assert.match(txt, /The final layer/);
  assert.match(txt, /#Food #Reels/);
  console.log("Caption, hashtags, platform, editable copy and TXT passed");
  if (process.argv.includes("--scan")) {
    await click("Scan video");
    await page
      .getByRole("button", { name: "Scan video" })
      .waitFor({ timeout: 70000 });
    const status = await page.locator(".postKit [role=status]").innerText();
    console.log(status);
    assert.doesNotMatch(status, /unavailable|Could not/);
  }
  await click("Back to moments");
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = () =>
    page
      .locator("article")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert(await fits());
  await click("Change video");
  assert(await fits());
  await page.route("https://files.example.test/demo.mp4", (r) =>
    r.fulfill({
      path: src,
      contentType: "video/mp4",
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await click("Direct file");
  await page
    .locator("article input[type=url]")
    .fill(process.env.SHORTS_URL || "https://files.example.test/demo.mp4");
  const [original] = await Promise.all([
    page.waitForEvent("download"),
    click("Get file"),
  ]);
  assert(await original.path());
  console.log("Original downloaded", original.suggestedFilename());
  await page
    .getByText("Edit this clip")
    .waitFor({ timeout: 18000 })
    .catch(async () => {
      throw Error(await page.locator("article").innerText());
    });
  await page.locator(".moment img").first().waitFor({ timeout: 45000 });
  assert(await page.getByText("Edit this clip", { exact: true }).isDisabled());
  await click("Landscape 16:9");
  await click("Edit this clip");
  await page.getByText("Render timeline").waitFor();
  await click("Change video");
  await click("Video editor");
  await page.locator(".vidUpload input").setInputFiles(src);
  await page.getByText("Render timeline").waitFor();
  await page.getByTitle("Close dialog").click();
  await page.locator("input[type=file]").first().setInputFiles(src);
  await page.getByText("Edit video", { exact: true }).waitFor();
  await click("Videos");
  await click("Use selected video");
  await page.getByText("Edit this clip").waitFor();
  console.log(
    "Mobile, URL, full editor and queue passed",
    process.env.SHORTS_URL ? "live HTTPS" : "fixture",
  );
} finally {
  await browser.close();
  await server?.close();
}
