import { preview } from "vite";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
const server = await preview({ preview: { host: "127.0.0.1", port: 4179 } });
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 800 },
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", console.error);
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector(".drop");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "dist/desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "dist/mobile.png", fullPage: true });
  assert(await page.evaluate(() => document.body.scrollWidth <= 390));
  await page.setViewportSize({ width: 1366, height: 800 });
  const file = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 800;
    c.height = 600;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "red";
    ctx.fillRect(0, 0, 400, 600);
    return c.toDataURL().split(",")[1];
  });
  const png = {
    name: "sample.png",
    mimeType: "image/png",
    buffer: Buffer.from(file, "base64"),
  };
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  async function get(name) {
    const [d] = await Promise.all([page.waitForEvent("download"), click(name)]);
    return fs.readFile(await d.path());
  }
  async function run() {
    await page.locator("#forge").click();
    await page.waitForFunction(
      () =>
        document.querySelector(".action")?.textContent.includes("processed"),
      null,
      { timeout: 30000 },
    );
    if ((await page.locator(".result").count()) === 0)
      throw Error(await page.locator("main").innerText());
  }
  const input = page.locator("input[type=file]");
  await input.setInputFiles(png);
  await page.waitForSelector(".preview");
  const cmd = page.locator(".cmd input");
  async function transform(command) {
    await cmd.fill(command);
    await cmd.press("Enter");
    await run();
    return get("Download");
  }
  const jpg = await transform("JPG 600x600 exact 50 KB");
  assert.equal(jpg.length, 51200);
  assert.equal(jpg[0], 255);
  assert(await page.locator(".compare").count());
  assert.equal((await transform("PNG exact 80 KB")).length, 81920);
  assert.equal(
    (await transform("WebP under 50 KB")).toString("ascii", 8, 12),
    "WEBP",
  );
  await click("Portal Mode");
  await run();
  assert.match(await page.locator(".result").innerText(), /Ready/);
  await input.setInputFiles(png);
  await page.waitForSelector(".entry:nth-child(3)");
  assert.equal(
    (await transform("PDF under 100 KB")).toString("ascii", 0, 4),
    "%PDF",
  );
  assert.equal(
    Object.keys((await JSZip.loadAsync(await get("ZIP (2)"))).files).length,
    2,
  );
  const merged = await get("Merge PDF");
  assert.equal((await PDFDocument.load(merged)).getPageCount(), 2);
  await page.reload();
  await input.setInputFiles({
    name: "merged.pdf",
    mimeType: "application/pdf",
    buffer: merged,
  });
  await page.getByPlaceholder("All pages or 1, 3-5").fill("2");
  await page.getByLabel("Rotate clockwise").selectOption("90");
  await run();
  const single = await PDFDocument.load(await get("Download"));
  assert.equal(single.getPageCount(), 1);
  assert.equal(single.getPage(0).getRotation().angle, 90);
  await page.reload();
  await page.evaluate((data) => {
    const dt = new DataTransfer();
    dt.items.add(
      new File(
        [Uint8Array.from(atob(data), (x) => x.charCodeAt(0))],
        "wrong.jpg",
        { type: "image/jpeg" },
      ),
    );
    document
      .querySelector(".drop")
      .dispatchEvent(
        new DragEvent("drop", { bubbles: true, dataTransfer: dt }),
      );
  }, file);
  await page.waitForSelector(".preview");
  assert.match(await page.locator("main").innerText(), /differs/);
  await transform("JPG under 1 bytes");
  assert.match(await page.locator(".result").innerText(), /Outside target/);
  console.log("Image, target, portal, batch and PDF checks passed");
  await page.reload();
  const wav = Buffer.alloc(16044);
  wav.write("RIFF");
  wav.writeUInt32LE(16036, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(16000, 40);
  await input.setInputFiles({
    name: "tone.wav",
    mimeType: "audio/wav",
    buffer: wav,
  });
  await page.waitForSelector("audio");
  await run();
  assert((await get("Download")).length > 100);
  console.log("Audio check passed");
  await page.reload();
  const clip = Buffer.from(
    "R0lGODlhIAAgAIEAAP8AAAAAAAAAAAAAACH5BAAyAAAALAAAAAAgACAAAAg1AAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWLGDNq3Mixo8ePIEOKHEmypMmTKFOqXMlSZEAAIfkEATIAAQAsAAAAACAAIACBAAD/AAAAAAAAAAAACDUAAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcyLGjx48gQ4ocSbKkyZMoU6pcyVJkQAA7",
    "base64",
  );
  await input.setInputFiles({
    name: "animation.gif",
    mimeType: "image/gif",
    buffer: clip,
  });
  await page.waitForSelector(".preview");
  await run();
  const movie = await get("Download");
  assert.equal(movie.toString("ascii", 4, 8), "ftyp");
  await page.reload();
  await input.setInputFiles({
    name: "movie.mp4",
    mimeType: "video/mp4",
    buffer: movie,
  });
  await page.waitForSelector("video");
  await page.getByLabel("Output format").selectOption("Frame");
  await run();
  assert.equal((await get("Download")).toString("ascii", 1, 4), "PNG");
  console.log("Video conversion and frame extraction passed");
} finally {
  await browser?.close();
  await server.close();
}
