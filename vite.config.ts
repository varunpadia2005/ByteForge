import { defineConfig } from "vite";
import { localLinks } from "./local/plugin.mjs";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const packs = ["eng", "hin"].map((lang) => ({
  fileName: "ocr/" + lang + ".traineddata.gz",
  path:
    "node_modules/@tesseract.js-data/" +
    lang +
    "/4.0.0_best_int/" +
    lang +
    ".traineddata.gz",
}));
export default defineConfig({
  plugins: [
    {
      name: "compressed-media-engine",
      enforce: "post",
      generateBundle(_, bundle) {
        for (const asset of Object.values(bundle)) {
          if (asset.type === "asset" && /ffmpeg-core-.*\.wasm$/.test(asset.fileName))
          {
            const data = gzipSync(asset.source);
            const size = Math.ceil(data.length / 12);
            for (let i = 0; i < 12; i++)
              this.emitFile({
                type: "asset",
                fileName: asset.fileName + ".part" + i,
                source: data.subarray(i * size, (i + 1) * size),
              });
          }
        }
      },
    },
    {
      name: "local-ocr-models",
      generateBundle() {
        for (const pack of packs)
          this.emitFile({
            type: "asset",
            fileName: pack.fileName,
            source: readFileSync(pack.path),
          });
      },
      configureServer(server) {
        for (const pack of packs)
          server.middlewares.use("/" + pack.fileName, (_req, res) => {
            res.setHeader("Content-Type", "application/octet-stream");
            res.end(readFileSync(pack.path));
          });
      },
    },
    {
      name: "byteforge-local",
      configureServer: localLinks,
      configurePreviewServer: localLinks,
    },
  ],
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/core"] },
});
