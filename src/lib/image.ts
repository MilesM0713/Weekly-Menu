import { processImage, type Quality } from "./imageCodec";
export async function compress(
  blob: Blob,
  quality: Quality = "标准",
): Promise<Blob> {
  if (
    typeof Worker === "undefined" ||
    typeof OffscreenCanvas === "undefined" ||
    typeof createImageBitmap === "undefined"
  )
    return processImage(blob, quality);
  const worker = new Worker(new URL("./image.worker.ts", import.meta.url), {
    type: "module",
  });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = (e) =>
        e.data.error ? reject(Error(e.data.error)) : resolve(e.data.blob);
      worker.onerror = () => reject(Error("图片处理失败，请更换图片"));
      worker.postMessage({ blob, quality });
    });
  } finally {
    worker.terminate();
  }
}
