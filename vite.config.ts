import { defineConfig } from "vite";
import { localLinks } from "./local/plugin.mjs";
export default defineConfig({
  plugins: [
    {
      name: "byteforge-local",
      configureServer: localLinks,
      configurePreviewServer: localLinks,
    },
  ],
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/core"] },
});
