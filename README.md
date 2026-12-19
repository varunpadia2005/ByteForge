# ByteForge

**[Launch ByteForge on Vercel](https://byteforge-five-liard.vercel.app/)** · [Download the 25-second demo (MP4, 1.3 MB)](https://github.com/varunpadia2005/ByteForge/raw/refs/heads/main/docs/media/byteforge-demo.mp4) · [Screenshots](#screenshots)

Convert and compress files, edit images and PDFs, record your screen, or turn a video into a vertical short. Local files are processed in your browser. YouTube links use a hosted function. Additional video providers are available locally.

## Quick demo

Watch a landscape video become a captioned vertical MP4, from picking a five-second moment to drafting a post. The recording skips most of the render wait.

[![ByteForge walkthrough showing clip selection, vertical framing, captions, MP4 export and title suggestions](docs/media/preview.gif)](docs/media/byteforge-demo.mp4)

## Screenshots

Select an image to see it at full size.

| Workspace in light mode | Comparing suggested moments |
| --- | --- |
| [![File queue, upload area and output settings](docs/media/workspace.png)](docs/media/workspace.png) | [![Five-second cuts with timestamped thumbnails in dark mode](docs/media/moments.png)](docs/media/moments.png) |
| **Vertical timeline** | **Post details** |
| [![Portrait preview with caption and trim controls](docs/media/timeline.png)](docs/media/timeline.png) | [![Editable title ideas, description, hashtags and pinned comment](docs/media/post-details.png)](docs/media/post-details.png) |

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. On a fresh checkout, the optional **Video & links** helper also needs Python 3.11+ on PATH and a one-time `npm run setup:links`. This installs isolated Python dependencies in .venv. Node 24, yt-dlp and FFmpeg run locally. Use the HTTP localhost URL printed by Vite.

## Video & links

The optional standalone backend uses the root Dockerfile and Render blueprint. Set `FRONTEND_ORIGIN` to the exact HTTPS frontend origin. After checking the service’s `/health` endpoint, set `VITE_VIDEO_API` on Vercel to the full HTTPS service URL ending in `/api/video` and rebuild. Leaving it unset keeps the same-origin endpoint. The browser sends only a YouTube ID, quality selection and permission confirmation. Hosting separately does not guarantee YouTube will allow a request.

Open **Videos → Make shorts** to select a queued video, upload a file, paste a video page URL or use a direct HTTPS video URL that permits browser access. The same link restrictions apply as for downloads. Choose a duration under a minute, from 1 to 2½ minutes, or from 2½ to 4 minutes. Longer options require enough source footage.

The picker samples up to 160 frames locally. **Trend potential** weights changes in the opening fifth more heavily than average movement. This is a visual heuristic with no audience data or prediction of views. Compare the moments by time, motion or opening activity, or set the start manually. Choose **Edit this short** to adjust the timeline and export. Vertical exports use 720 × 1280, with centre crop or full-frame padding. Square exports use 720 × 720. Choose the original frame to retain source dimensions.

After rendering, **Post details** drafts titles, a description, hashtags and a pinned comment from the captions or source name. Edit the topic, choose a platform and copy or download the result. **Scan video** samples three frames locally for English text and subject suggestions. The first scan downloads the [EfficientNet Lite0 model](https://storage.googleapis.com/mediapipe-models/image_classifier/efficientnet_lite0/float32/1/efficientnet_lite0.tflite) from Google. Check the suggestions before use. The scanner does not transcribe speech or measure live trends.

Run `node local/test-shorts.mjs` after building with the editor test prerequisites. Set `SHORTS_URL` to a direct HTTPS video URL to replace the local URL fixture. Add `--scan` to test the optional model and `--production` to test the deployed site.

On Vercel, choose **Video & links → Video link**, paste a public YouTube URL, confirm permission and choose **Get video + audio**. The browser sends the video ID, resolution ceiling and confirmation to the Python function. It selects the highest available resolution within the ceiling, merges the original streams when necessary and checks both tracks with FFmpeg. The container can be MKV, WebM or MP4. Hosted downloads are limited to 30 minutes and 128 MiB, subject to execution time and provider availability. The function uses a temporary directory per request. **Save again** uses the browser copy while the dialog is open.

Choose **Download then make a clip** to save the original and open the same file in the clip picker. Choose **Landscape 16:9** (1280 × 720 with padding as needed), **Portrait 9:16** (720 × 1280 centre crop) or **Original** before editing. **Download then edit full video** opens the full timeline. After a hosted download, **Make shorts from download** and **Edit download** also reuse the browser copy. Visitors need only a browser.

YouTube sometimes requires bot verification from cloud servers even for public videos. The app reports this and cannot complete those requests. For your own uploads, use YouTube Studio and select **Choose file for shorts** in ByteForge, or choose **Use a direct video URL** for a browser-accessible original. No account credentials or browser cookies are accepted. The production build includes Vercel Web Analytics through the React adapter.

To verify a deployment, set `BYTEFORGE_URL` to its HTTPS origin and run `node local/test-live.mjs --single --shorts` after a build with Edge and FFmpeg installed for verification. The test checks a public test clip, its 1080p frames, non-silent audio, a repeat download and a captioned 720 × 1280 export. Add `--direct` for an independent HTTPS MP4 test. Set `BYTEFORGE_TEST_VIDEO=HOfdboHvshg` and add `--check-file-fallback` to check the file picker with the W3C-hosted Sintel trailer if YouTube requests sign-in. This still reports a failed YouTube download.

With permission from the rights holder and platform, paste a supported HTTPS video page, choose Best available or a resolution ceiling, and choose Download or Open in ByteForge. The helper requests separate video and audio or a combined source, merges without re-encoding and checks both streams. YouTube, Vimeo and other listed hosts depend on site availability. Login-only, restricted and protected streams are unsupported. For your own YouTube uploads, Studio remains available. Direct file uses the browser and requires cross-origin access.

The local endpoint is only registered in Vite dev and preview, never in the static site bundle. It accepts one job at a time. Jobs stop after about 90 seconds without progress. There is a 1 GiB per-stream limit where sizes are available. Do not expose the Vite server on the internet. Verified downloads are kept in temporary storage for ten minutes for the Save again link. Normal failures and cancellation trigger cleanup. Keep dependencies updated if a site changes.

The status panel shows elapsed time, track progress, bytes, speed and ETA where available. ByteForge checks candidate streams, prefers direct transfers at equal resolution and frame rate, and stops on missing fragments. The output container depends on the selected codecs. Keep the panel open until the browser starts the download.

## Verification

For a production build and end-to-end tests run

```sh
npm run build
npm test
```

Tests launch an installed Microsoft Edge browser via Playwright. Set `BROWSER_CHANNEL=chrome` to use installed Chrome instead. For the extended suite, run `.venv/Scripts/python local/test_media.py` on Windows or `.venv/bin/python local/test_media.py` on macOS/Linux after building, then set the environment variable `MEDIA_FIXTURE=dist/source.mp4` before running npm test. The Python test simulates a video site over loopback with separate picture and sound, without contacting external sites. The suite uses synthetic files, reads actual downloads, and writes desktop and mobile screenshots in the ignored dist folder.

For the optional live test, start the app locally on port 5173, run the build and helper setup, then run `node local/test-live.mjs`. This contacts YouTube for a short downloader test clip and checks cancellation, retry, the downloaded resolution, audio/video decoding and re-saving. It expects the clip to remain available at 1080p.

## Quick tour

- Drop, paste or browse for files. Select a queue entry to preview it. **Transform all** uses shared settings. Each completed item has a download button. Two or more successful outputs enable ZIP export.
- Press **Ctrl K** and type `JPG 600x600 between 20 and 50 KB`. Press Enter to configure and **Ctrl Enter** to run. The command parser recognizes image formats, dimensions, quality percentages, KB, MB and bytes. Check the resulting controls before running.
- Leave one dimension empty to preserve aspect ratio. With both dimensions set, choose crop, contain or stretch. Canvas exports discard EXIF. JPG and image-to-PDF use white backgrounds.
- **Portal Mode** has editable example photo and signature settings. Verify the receiving portal's actual requirements. The app checks the generated output against your settings only.
- **Workflows** saves named presets in local storage. Choose a profile, set image dimensions, watermark, output format, size and filename pattern, then Apply or Run on the queue. Duplicate opens a copy to save. Export and import individual JSON recipes. Use {name} for the input stem and {n} for a three-digit sequence.
- **Edit image** opens a canvas for free or fixed-ratio cropping, rotating, drawing, captions, covering areas and colour adjustments. Drag to crop or draw. Use Undo or Redo before applying. Use the restore arrow to recover the original input after applying. Transform to export.
- **Edit PDF** offers page previews, drag reordering, rotation and removal. Click a thumbnail for text or handwritten signatures. Annotated pages are flattened to images at preview resolution. Keep originals. This is not a certified PDF sanitization or digital signing tool.
- **Settings → Remember this session** opts into IndexedDB storage for queue files, originals, applied edits, selected file and transformation settings. It excludes unfinished editor operations, undo stacks and export results. Turning recovery off deletes the saved session. The default is off. Browser storage limits and eviction apply. Avoid shared browsers.
- **File Doctor** compares the detected signature with the filename and shows basic file properties. It is not a malware scanner.
- Select **PDF** for images, or load PDFs to select pages such as `3,1-2`, rotate and merge. Page copying may discard interactive fields, links or signatures. Keep originals.
- **Media Lab** loads FFmpeg WebAssembly on first export. Use small clips. Preview support depends on browser codecs. Try MP4, MOV, WebM, GIF, frame extraction or audio output in MP3, WAV, FLAC, M4A or AAC. A video needs an audio stream for audio extraction.
- PDF inputs can also export JPG, PNG or WebP (ZIP for multiple pages), searchable text as TXT or DOCX, and a PPTX slide image per page. Word conversion extracts text without reconstructing layout. For scans, select **OCR** beside the input name. Choose English or Hindi and select page numbers (page 1 by default, clear for all). Review the result before copying or saving TXT or Word. OCR discards layout, and accuracy depends on image quality. Language data and the web worker load from the app's own assets.
- **Compress** automatically previews a single image or PDF up to 12 MB. Change quality to recompute the actual output. For videos and larger inputs, use Transform to preview before saving. Video export supports MP4, MOV, WebM, MKV and AVI. Browser playback support varies.
- PDF compression flattens pages to JPEG, discarding selectable text and interactive elements. Lowering the target can reduce DPI and quality. This is most useful for large scanned documents. Already compact text PDFs can grow. Keep the original when the reduction check fails.

## Precision and limits

1 KB means 1024 bytes. Under is inclusive. The engine adjusts lossy quality when needed, keeping explicitly requested dimensions. Compress can also downscale images when both dimensions are blank and the option is enabled. PNG uses lossless canvas encoding. Exact and Between can increase JPG and PNG bytes with JPEG comment segments or an ancillary PNG chunk after encoding. This does not restore quality. Upload services may strip or reject padding. Tiny gaps may not fit a chunk. Check the actual output size and warnings. Missed targets remain available for manual download.

Image output is capped at 32 megapixels, 16384 pixels per side and 32 MiB of added padding. Memory limits vary by device. The app does not provide general Office input conversion, universal format support, arbitrary streaming-site downloads or guaranteed PDF compression.

## Source layout

- `src/main.tsx` handles queue state, settings, shortcuts and downloads.
- `src/engine.ts` handles file inspection, image rendering, sizing, command parsing and PDF operations.
- `src/pdf.ts` renders pages and exports documents. `src/Scanner.tsx` handles local Tesseract OCR.
- `src/Studio.tsx` and `src/PdfStudio.tsx` provide the image and page editors.
- `src/Workflows.tsx` manages presets. `src/session.ts` handles opt-in IndexedDB storage.
- `local/` contains the optional link helper and its synthetic media test.
- `src/media.ts` runs the optional FFmpeg worker.
- `src/widgets.tsx` contains the upload graphic, comparison control and waveform.
- `test.mjs` exercises the built app in a browser.

Build output, installed packages and local secrets are excluded from Git. Dependencies retain their own licenses. The optional @ffmpeg/core package declares GPL-2.0-or-later. Review dependency redistribution requirements before publishing a bundled build.

## Portrait AI

Choose Edit image → Portrait AI → Remove background. Choose transparent or a solid replacement and export PNG for transparency. Designed for people, with approximate edges around hair and fine details. Processing uses the locally bundled [Google MediaPipe Selfie Segmenter model](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite) and the MediaPipe Tasks Vision runtime. See the [model documentation](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) and [MediaPipe license](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). Set PORTRAIT_FIXTURE to a local portrait for the optional foreground coverage test.

## Record and edit

To save a screen recording with voice as MP4, select **Record → Screen → Include microphone**, share the desired surface, allow microphone access, then choose **Stop recording → Edit recording → Render timeline → Download MP4**. The direct recording download preserves WebM.

### Verification

On Windows with Edge and local FFmpeg installed, start the development server at localhost port 5173. Run `node local/test-hardware.mjs --record-mic` only when ready to capture about five seconds of real microphone audio and a dedicated browser tab. The test checks motion and audio before and after trimming and captioning, and closes the temporary browser context. Run `node local/test-editors.mjs --production` after a local build to check the public deployment with generated files and simulated devices.

### Editor controls

- Choose **Record** on localhost or HTTPS in Chrome or Edge. Pick a screen, webcam or microphone, then grant browser access. Shared audio depends on the selected source and browser. Pause, resume and stop to preview the result. Choose **Edit recording** to continue.
- Choose **Edit video** on a playable video. Split at the playhead, reorder or trim clips, add a caption per segment and mix music. Render to review the full timeline before saving an MP4. The first clip sets the frame size. Use short clips since browser encoding uses local memory.
- Choose **Edit audio** to trim and arrange waveforms, adjust gain and fades, gate quiet passages, normalize or mix down to mono. Preview and save as WAV.
- Enable **Reduce animations** in settings to limit motion. The interface also respects the system motion preference.

After `npm run build`, run `node local/test-editors.mjs` with Edge installed and FFmpeg at `.venv/ffmpeg.exe` on Windows or `.venv/ffmpeg` elsewhere. Set BROWSER_CHANNEL to select another installed Chromium channel. Tests simulate capture sources with generated media and inspect actual exports. Physical devices and the operating system share picker require manual verification.
