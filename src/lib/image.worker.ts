import { processImage } from "./imageCodec";
self.onmessage = async (e) => {
  try {
    self.postMessage({ blob: await processImage(e.data.blob, e.data.quality) });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "压缩失败" });
  }
};
