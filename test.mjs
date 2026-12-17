import { preview, createServer } from "vite";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
const server = process.env.TEST_DEV
  ? await (
      await createServer({ server: { host: "127.0.0.1", port: 4181 } })
    ).listen()
  : await preview({ preview: { host: "127.0.0.1", port: 4179 } });
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 800 },
  });

  page.on("pageerror", console.error);
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  page.setDefaultTimeout(25000);
  await page.waitForSelector(".drop");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "dist/desktop.png" });
  assert(await page.locator(".app.light").count());
  await page.setViewportSize({ width: 1784, height: 904 });
  await page.screenshot({ path: "dist/wide.png" });
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await page.reload();
  await page.waitForSelector(".app:not(.light)");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "dist/dark.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await page.reload();
  await page.waitForSelector(".app.light");
  await page.evaluate(() => document.fonts.ready);
  console.log("Light default and theme persistence passed");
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
    if (name === "Download")
      assert.equal(
        d.suggestedFilename(),
        await page.locator(".result b").innerText(),
      );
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
  if (process.env.PORTRAIT_FIXTURE) {
    await input.setInputFiles(process.env.PORTRAIT_FIXTURE);
    await click("Edit image");
    await click("Portrait AI");
    await click("Remove background");
    await page.waitForFunction(
      () =>
        !document.querySelector('[title="Undo"]').disabled ||
        document.querySelector(".studio small").textContent,
    );
    const coverage = await page.locator(".surface canvas").evaluate((c) => {
      const ctx = c.getContext("2d");
      const alpha = ctx
        .getImageData(0, 0, c.width, c.height)
        .data.filter((_, i) => i % 4 === 3);
      return [
        alpha.filter((x) => x < 10).length,
        alpha.filter((x) => x > 245).length,
      ];
    });
    console.log("Transparent and foreground pixels", coverage);
    assert(coverage.every((x) => x > 10000));
    await page.reload();
  }
  await input.setInputFiles(png);
  await page.waitForSelector(".preview");
  await click("Edit image");
  const canvas = page.locator(".surface canvas");
  await page.waitForFunction(
    () => document.querySelector(".surface canvas")?.width === 800,
  );
  await click("Portrait AI");
  await click("Remove background");
  await page.waitForFunction(
    () =>
      document.querySelector(".studio small").textContent ||
      !document.querySelector('[title="Undo"]').disabled,
    null,
    { timeout: 45000 },
  );
  const detection = await page.locator(".studio small").innerText();
  if (detection) assert.match(detection, /No person detected/);
  else await page.getByTitle("Undo", { exact: true }).click();
  console.log("Local portrait inference passed");
  await click("Crop");
  const bounds = await canvas.boundingBox();
  await page.mouse.move(bounds.x + 5, bounds.y + 5);
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.up();
  assert(await canvas.evaluate((c) => c.width < 420));
  await page.getByTitle("Undo", { exact: true }).click();
  assert.equal(await canvas.evaluate((c) => c.width), 800);
  await page.getByTitle("Redo", { exact: true }).click();
  await click("Text");
  await canvas.click();
  await click("Use edited image");
  await page.waitForSelector('[title="Restore original"]');
  await page.getByTitle("Restore original").click();
  await page.waitForSelector('[title="Restore original"]', {
    state: "detached",
  });
  console.log("Studio crop, undo/redo and restore passed");
  await page.getByTitle("Settings").click();
  await page.getByLabel("Remember this session").check();
  await page.getByRole("status").filter({ hasText: "Saved locally" }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Edit image" }).waitFor();
  assert.match(await page.locator(".entry").innerText(), /sample.png/);
  await page.getByTitle("Settings").click();
  await page.getByLabel("Remember this session").uncheck();
  await page.getByText("Saved session deleted").waitFor();
  await page.reload();
  await page.waitForSelector(".drop");
  assert.equal(await page.locator(".entry").count(), 0);
  await input.setInputFiles(png);
  await page.waitForSelector(".preview");
  console.log("Session restore and deletion passed");
  await click("Workflows");
  await click("Web pack · 100 KB");
  await page.getByLabel("Workflow name").fill("Social");
  await page.getByLabel("Watermark").fill("Sample");
  await click("Save workflow");
  await page.keyboard.press("Escape");
  await click("Workflows");
  await click("Social");
  await click("Run on 1");
  await page.waitForSelector(".result");
  assert.equal(await page.locator(".result b").innerText(), "web-001.webp");
  assert.equal((await get("Download")).toString("ascii", 8, 12), "WEBP");
  await page.getByTitle("Reset", { exact: true }).click();
  console.log("Named workflows, watermark and numbering passed");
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
  await click("Edit PDF");
  await page.getByTitle("Move later").first().click();
  assert.match(await page.locator(".sheet code").first().innerText(), /2/);
  await page.getByTitle("Delete page").last().click();
  await page.getByTitle("Rotate page").click();
  await click("Annotate page 2");
  await click("Text");
  await page.locator(".surface canvas").click();
  await click("Apply to page");
  await page.getByText("Page 2 · Edited").waitFor();
  await click("Use edited PDF");
  await page.getByTitle("Restore original").waitFor();
  await run();
  const annotated = await PDFDocument.load(await get("Download"));
  assert.equal(annotated.getPageCount(), 1);
  assert.equal(annotated.getPage(0).getRotation().angle, 90);
  await page.getByTitle("Restore original").click();
  await page.waitForSelector('[title="Restore original"]', {
    state: "detached",
  });
  console.log("Visual PDF edits and original recovery passed");
  await page.getByPlaceholder("All pages or 1, 3-5").fill("2");
  await page.getByLabel("Rotate clockwise").selectOption("90");
  await run();
  const single = await PDFDocument.load(await get("Download"));
  assert.equal(single.getPageCount(), 1);
  assert.equal(single.getPage(0).getRotation().angle, 90);
  const selectFormat = async (f) => {
    await page.getByLabel("Output format").selectOption(f);
    await run();
    return get("Download");
  };
  assert.equal((await selectFormat("JPG"))[0], 255);
  assert.equal((await selectFormat("WebP")).toString("ascii", 8, 12), "WEBP");
  await page.getByPlaceholder("All pages or 1, 3-5").fill("");
  assert.equal(
    Object.keys((await JSZip.loadAsync(await selectFormat("PNG"))).files)
      .length,
    2,
  );
  assert(
    (await JSZip.loadAsync(await selectFormat("PPTX"))).file(
      "ppt/slides/slide2.xml",
    ),
  );
  assert.match(await page.locator(".result b").innerText(), /\.pptx$/);
  const textDoc = await PDFDocument.create();
  textDoc.addPage().drawText("Hello ByteForge", { x: 50, y: 300 });
  await page.reload();
  await input.setInputFiles({
    name: "letter.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await textDoc.save()),
  });
  assert.match((await selectFormat("TXT")).toString(), /Hello ByteForge/);
  assert(
    (await JSZip.loadAsync(await selectFormat("DOCX"))).file(
      "word/document.xml",
    ),
  );
  await click("Compress");
  await page.waitForSelector(".result");
  assert.equal(
    (await PDFDocument.load(await get("Download"))).getPageCount(),
    1,
  );
  console.log("PDF pages, Word, slides, text and compression checks passed");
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
  const noise = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 700;
    canvas.height = 700;
    const ctx = canvas.getContext("2d"),
      data = ctx.createImageData(700, 700);
    for (let i = 0; i < data.data.length; i += 4) {
      data.data[i] = Math.random() * 255;
      data.data[i + 1] = Math.random() * 255;
      data.data[i + 2] = Math.random() * 255;
      data.data[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    return canvas.toDataURL().split(",")[1];
  });
  await input.setInputFiles({ ...png, buffer: Buffer.from(noise, "base64") });
  await click("Compress");
  await page.waitForSelector(".result");
  assert((await get("Download")).length <= 102400);
  await page.getByLabel("Output format").selectOption("PNG");
  await page.waitForSelector(".result");
  assert((await get("Download")).length <= 102400);
  console.log("Auto-preview JPG and PNG size checks passed");
  const scan = await PDFDocument.create();
  const scanImg = await scan.embedPng(Buffer.from(noise, "base64"));
  scan.addPage([700, 700]).drawImage(scanImg);
  await page.reload();
  await input.setInputFiles({
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await scan.save()),
  });
  await page.waitForSelector(".preview");
  await click("Compress");
  await page.getByLabel("Target KB").fill("130");
  await page.waitForSelector(".result");
  assert((await get("Download")).length <= 130 * 1024);
  await page.screenshot({ path: "dist/pdf-preview.png" });
  console.log("Scanned PDF target check passed");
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
  if (process.env.MEDIA_FIXTURE) {
    await page.reload();
    await input.setInputFiles(process.env.MEDIA_FIXTURE);
    await page.waitForSelector("video");
    await page.getByLabel("Target MB").fill("0.2");
    for (const f of ["WebM", "MOV", "MKV", "AVI", "MP4"]) {
      const data = await selectFormat(f);
      await fs.writeFile("dist/clip." + f.toLowerCase(), data);
      console.log(f, data.length);
    }
    await click("Compress");
    await run();
    const compressed = await get("Download");
    assert(compressed.length < (await fs.stat(process.env.MEDIA_FIXTURE)).size);
    console.log("Auto-compressed video bytes", compressed.length);
    await page.reload();
    await input.setInputFiles("dist/clip.webm");
    assert((await selectFormat("MP3")).length > 500);
    console.log("Muxed audio check passed");
  }
  await page.reload();
  await click("Video & links");
  await page.locator("input[type=url]").fill("https://example.org/not-video");
  await page.locator("article input[type=checkbox]").check();
  await click("Get video + audio");
  await page.waitForFunction(
    () =>
      document
        .querySelector("article [role=status]")
        ?.textContent.includes("supported site") ||
      document
        .querySelector("article [role=status]")
        ?.textContent.includes("setup:links"),
  );
  console.log("Link validation passed");
  await page.reload();
  const letters = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 850;
    c.height = 200;
    const g = c.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0, 0, 850, 200);
    g.fillStyle = "black";
    g.font = "bold 70px Arial";
    g.fillText("HELLO WORLD", 60, 125);
    return c.toDataURL().split(",")[1];
  });
  await input.setInputFiles({ ...png, buffer: Buffer.from(letters, "base64") });
  await click("OCR");
  await click("Scan text");
  await page.waitForFunction(
    () => document.querySelector("textarea")?.value.includes("HELLO"),
    null,
    { timeout: 45000 },
  );
  assert.match((await get("Save TXT")).toString(), /WORLD/);
  console.log("Local OCR passed");
  await page.reload();
  const hindi = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1000;
    c.height = 240;
    const g = c.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "black";
    g.font = "80px Nirmala UI, sans-serif";
    g.fillText("भारत मेरा देश है", 60, 150);
    return c.toDataURL().split(",")[1];
  });
  const hindiPDF = await PDFDocument.create();
  const picture = await hindiPDF.embedPng(Buffer.from(hindi, "base64"));
  hindiPDF.addPage([500, 120]).drawImage(picture, { width: 500, height: 120 });
  await input.setInputFiles({
    name: "hindi.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await hindiPDF.save()),
  });
  await click("OCR");
  await page.getByLabel("Language").selectOption("hin");
  await click("Scan text");
  await page.waitForFunction(
    () => !document.querySelector("textarea")?.disabled,
  );
  const recognized = await page.locator("textarea").inputValue();
  console.log("Hindi OCR on raster PDF:", recognized);
  assert.match(recognized, /भारत|देश/);
  assert(
    (await JSZip.loadAsync(await get("Save Word"))).file("word/document.xml"),
  );
} finally {
  await browser?.close();
  await server.close();
}
