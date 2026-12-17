import { ImageSegmenter } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
const modelAssetPath = "/selfie_segmenter.tflite";

export async function portraitMask(source: HTMLCanvasElement) {
  const segmenter = await ImageSegmenter.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      baseOptions: { modelAssetPath, delegate: "CPU" },
      runningMode: "IMAGE",
      outputConfidenceMasks: true,
    },
  );
  try {
    const canvas = document.createElement("canvas");
    const ratio = Math.min(1, 1024 / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * ratio));
    canvas.height = Math.max(1, Math.round(source.height * ratio));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const result = segmenter.segment(canvas);
    try {
      const mask = result.confidenceMasks?.[0];
      if (!mask) throw Error("Portrait detection failed");
      const confidence = mask.getAsFloat32Array();
      canvas.width = mask.width;
      canvas.height = mask.height;
      const pixels = ctx.createImageData(mask.width, mask.height);
      let count = 0;
      for (let i = 0; i < confidence.length; i++) {
        if (confidence[i] > 0.5) count++;
        pixels.data[i * 4 + 3] = (confidence[i] - 0.12) * 330;
      }
      if (count < confidence.length * 0.003)
        throw Error("No person detected. Try a clear portrait.");
      ctx.putImageData(pixels, 0, 0);
      return canvas;
    } finally {
      result.close();
    }
  } finally {
    segmenter.close();
  }
}
