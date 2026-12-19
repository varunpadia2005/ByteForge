import { ImageClassifier } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { createWorker, OEM } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";

const modelAssetPath =
  "https://storage.googleapis.com/mediapipe-models/image_classifier/efficientnet_lite0/float32/1/efficientnet_lite0.tflite";
export async function topics(
  url: string,
  signal: AbortSignal,
  report: (message: string) => void,
) {
  const video = document.createElement("video");
  video.muted = true;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const results = new Set<string>();
  let classifier: ImageClassifier | undefined;
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  function wait(event: string) {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(fail, 8000);
      function clear() {
        clearTimeout(timer);
        video.removeEventListener(event, done);
        video.removeEventListener("error", fail);
        signal.removeEventListener("abort", fail);
      }
      function done() {
        clear();
        resolve();
      }
      function fail() {
        clear();
        reject(Error("Frame unavailable"));
      }
      video.addEventListener(event, done);
      video.addEventListener("error", fail);
      signal.addEventListener("abort", fail);
    });
  }
  try {
    const loaded = wait("loadeddata");
    video.src = url;
    await loaded;
    canvas.width = Math.min(video.videoWidth, 720);
    canvas.height = Math.round(
      (canvas.width * video.videoHeight) / video.videoWidth,
    );
    report("Loading subject and text recognition…");
    const jobs = await Promise.allSettled([
      ImageClassifier.createFromOptions(
        { wasmLoaderPath, wasmBinaryPath },
        {
          baseOptions: { modelAssetPath },
          maxResults: 1,
          scoreThreshold: 0.45,
        },
      ),
      createWorker("eng", OEM.LSTM_ONLY, {
        langPath: location.origin + "/ocr",
        workerPath,
        corePath: corePath + "#engine.js",
        cacheMethod: "none",
      }),
    ]);
    if (jobs[0].status === "fulfilled") classifier = jobs[0].value;
    if (jobs[1].status === "fulfilled") worker = jobs[1].value;
    if (!worker && !classifier) throw Error("Recognition unavailable");
    for (const [i, ratio] of [0.12, 0.5, 0.85].entries()) {
      signal.throwIfAborted();
      report("Reading frame " + (i + 1) + " of 3…");
      const seeked = wait("seeked");
      video.currentTime = ratio * video.duration;
      await seeked;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const match =
        classifier?.classify(canvas).classifications[0]?.categories[0];
      if (match?.categoryName)
        results.add(match.categoryName.split(",")[0].replaceAll("_", " "));
      if (worker) {
        const { data } = await worker.recognize(canvas);
        if (data.confidence >= 65)
          for (const line of data.text.trim().split("\n")) {
            if (/[a-z]{3}/i.test(line)) results.add(line.trim().slice(0, 80));
          }
      }
    }
    return {
      suggestions: [...results].slice(0, 8),
      visual: !!classifier,
      text: !!worker,
    };
  } finally {
    video.removeAttribute("src");
    video.load();
    classifier?.close();
    await worker?.terminate();
  }
}
