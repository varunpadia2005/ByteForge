# ByteForge

A browser-based workstation for images, PDFs and short media clips. Local files are processed on the device. No account, backend or API keys required.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For a production build and end-to-end tests run

```sh
npm run build
npm test
```

Tests launch an installed Microsoft Edge browser via Playwright. Set `BROWSER_CHANNEL=chrome` to use installed Chrome instead. The suite uses synthetic files, reads actual downloads, and writes desktop and mobile screenshots in the ignored dist folder.

## Quick tour

- Drop, paste or browse for files. Select a queue entry to preview it. **Transform all** uses shared settings. Each completed item has a download button. Two or more successful outputs enable ZIP export.
- Press **Ctrl K** and type `JPG 600x600 between 20 and 50 KB`. Press Enter to configure and **Ctrl Enter** to run. The command parser recognizes image formats, dimensions, quality percentages, KB, MB and bytes. Check the resulting controls before running.
- Leave one dimension empty to preserve aspect ratio. With both dimensions set, choose crop, contain or stretch. Canvas exports discard EXIF. JPG and image-to-PDF use white backgrounds.
- **Portal Mode** has editable example photo and signature settings. Verify the receiving portal's actual requirements. The app checks the generated output against your settings only.
- **Workflows** stores one reusable settings profile in local storage. Theme preferences also persist. The file queue clears when you reload.
- **File Doctor** compares the detected signature with the filename and shows basic file properties. It is not a malware scanner.
- Select **PDF** for images, or load PDFs to select pages such as `3,1-2`, rotate and merge. Page copying may discard interactive fields, links or signatures. Keep originals.
- **Media Lab** loads FFmpeg WebAssembly on first export. Use small clips. Preview support depends on browser codecs. Try MP4, MOV, WebM, GIF, frame extraction or audio output in MP3, WAV, FLAC, M4A or AAC. A video needs an audio stream for audio extraction.
- Direct imports require authorized HTTPS URLs that permit cross-origin browser reads. The remote host receives a network request. For YouTube, use the Studio link to download your own content and then import it.

## Precision and limits

1 KB means 1024 bytes. Under is inclusive. The engine adjusts lossy quality when needed, keeping requested dimensions. PNG uses lossless canvas encoding. Exact and Between can increase JPG and PNG bytes with JPEG comment segments or an ancillary PNG chunk after encoding. This does not restore quality. Upload services may strip or reject padding. Tiny gaps may not fit a chunk. Check the actual output size and warnings. Missed targets remain available for manual download.

Image output is capped at 32 megapixels, 16384 pixels per side and 32 MiB of added padding. Memory limits vary by device. The app does not provide Office conversion, universal format support, arbitrary streaming-site downloads or guaranteed PDF compression.

## Source layout

- `src/main.tsx` handles queue state, settings, shortcuts and downloads.
- `src/engine.ts` handles file inspection, image rendering, sizing, command parsing and PDF operations.
- `src/media.ts` runs the optional FFmpeg worker.
- `src/widgets.tsx` contains the upload graphic, comparison control and waveform.
- `test.mjs` exercises the built app in a browser.

Build output, installed packages and local secrets are excluded from Git. Dependencies retain their own licenses. The optional @ffmpeg/core package declares GPL-2.0-or-later. Review dependency redistribution requirements before publishing a bundled build.
