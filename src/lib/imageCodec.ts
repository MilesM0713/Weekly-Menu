export const profiles = {
  节省空间: [800, 80, 150],
  标准: [1200, 200, 300],
  高清: [1600, 300, 500],
} as const;
export type Quality = keyof typeof profiles;
// Removing optional WebP chunks preserves the encoded pixels. EXIF still goes
// through orientation-aware decoding before removal.
async function stripOptionalChunks(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer()),
    view = new DataView(bytes.buffer);
  const chunks: Uint8Array<ArrayBuffer>[] = [bytes.slice(0, 12)];
  let skipped = false;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = view.getUint32(offset + 4, true),
      end = offset + 8 + size + (size % 2);
    if (end > bytes.length) throw Error("图片数据不完整");
    const name = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    if (name === "ICCP" || name === "XMP ") skipped = true;
    else {
      const chunk = bytes.slice(offset, end);
      if (name === "VP8X") chunk[8] &= ~0x24;
      chunks.push(chunk);
    }
    offset = end;
  }
  if (!skipped) return blob;
  new DataView(chunks[0].buffer).setUint32(
    4,
    chunks.reduce((n, c) => n + c.length, 0) - 8,
    true,
  );
  return new Blob(chunks, { type: "image/webp" });
}
export const sizeText = (n: number) =>
  n >= 1048576
    ? (n / 1048576).toFixed(1) + " MB"
    : Math.round(n / 1024) + " KB";

// Read encoded dimensions before allocating a decoded bitmap.
export async function inspect(blob: Blob) {
  if (blob.size > 48 * 1048576) throw Error("图片超过 48 MB，请先缩小照片");
  const a = new Uint8Array(await blob.arrayBuffer()),
    v = new DataView(a.buffer);
  const tag = (i: number, n: number) =>
    String.fromCharCode(...a.subarray(i, i + n));
  let width = 0,
    height = 0,
    clean = true,
    type = "";
  if (tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP") {
    type = "image/webp";
    if (v.getUint32(4, true) + 8 !== a.length) clean = false;
    for (let i = 12; i + 8 <= a.length;) {
      const k = tag(i, 4),
        len = v.getUint32(i + 4, true),
        p = i + 8;
      if (p + len > a.length) throw Error("图片数据不完整");
      if (k === "VP8 ") {
        width = v.getUint16(p + 6, true) & 16383;
        height = v.getUint16(p + 8, true) & 16383;
      } else if (k === "VP8L") {
        const bits = v.getUint32(p + 1, true);
        width = (bits & 16383) + 1;
        height = ((bits >>> 14) & 16383) + 1;
      } else if (k === "VP8X") {
        width = 1 + (v.getUint32(p + 4, true) & 0xffffff);
        height = 1 + (v.getUint32(p + 6, true) >>> 8);
      } else if (k !== "ALPH") clean = false;
      i = p + len + (len % 2);
    }
  } else if (a[0] === 137 && tag(1, 3) === "PNG") {
    type = "image/png";
    width = v.getUint32(16);
    height = v.getUint32(20);
    clean = false;
  } else if (a[0] === 255 && a[1] === 216) {
    type = "image/jpeg";
    let scan = false,
      ended = false;
    for (let p = 2; p + 1 < a.length;) {
      if (a[p++] !== 255) {
        if (scan) continue;
        throw Error("JPEG 标记无效");
      }
      while (a[p] === 255) p++;
      const marker = a[p++];
      if (scan && (marker === 0 || (marker >= 208 && marker <= 215))) continue;
      if (marker === 217) {
        ended = p === a.length;
        break;
      }
      scan = marker === 218;
      const len = v.getUint16(p);
      if (len < 2 || p + len > a.length) throw Error("照片数据无效");
      // A thumbnail-free JFIF header contains only density and format version.
      const plainJfif =
        marker === 224 &&
        len === 16 &&
        tag(p + 2, 5) === "JFIF\0" &&
        a[p + 14] === 0 &&
        a[p + 15] === 0;
      if ((marker >= 224 || marker === 254) && !plainJfif) clean = false;
      if ([192, 193, 194, 195].includes(marker)) {
        height = v.getUint16(p + 3);
        width = v.getUint16(p + 5);
      }
      p += len;
    }
    clean = clean && ended;
  } else
    throw Error("请选择 JPEG、PNG 或 WebP 图片；HEIC / HEIF 请先转换为 JPEG");
  if (!width || !height || width * height > 64000000)
    throw Error("图片损坏或分辨率超过 6400 万像素，请缩小后重试");
  return { width, height, type, clean };
}
export async function processImage(blob: Blob, quality: Quality) {
  let info = await inspect(blob);
  const [edge, target, max] = profiles[quality];
  if (info.type === "image/webp" && !info.clean && blob.size <= target * 1024) {
    blob = await stripOptionalChunks(blob);
    info = await inspect(blob);
  }
  let bitmap: ImageBitmap | HTMLImageElement;
  if (typeof createImageBitmap === "function")
    bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  else {
    const img = new Image(),
      url = URL.createObjectURL(blob);
    try {
      img.src = url;
      await img.decode();
      bitmap = img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  try {
    if (
      info.clean &&
      blob.type === info.type &&
      blob.size <= target * 1024 &&
      Math.max(bitmap.width, bitmap.height) <= edge
    )
      return blob;
    for (
      let scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      ;
      scale *= 0.78
    ) {
      const w = Math.max(1, Math.round(bitmap.width * scale)),
        h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas =
        typeof OffscreenCanvas !== "undefined"
          ? new OffscreenCanvas(w, h)
          : Object.assign(document.createElement("canvas"), {
              width: w,
              height: h,
            });
      const ctx = canvas.getContext("2d") as
        OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const encode = (type: string, q: number) =>
        "convertToBlob" in canvas
          ? canvas.convertToBlob({ type, quality: q })
          : new Promise<Blob>((ok, fail) =>
              canvas.toBlob(
                (b) => (b ? ok(b) : fail(Error("无法编码照片"))),
                type,
                q,
              ),
            );
      for (const q of [0.8, 0.72, 0.64, 0.56]) {
        let out = await encode("image/webp", q);
        if (out.type !== "image/webp") out = await encode("image/jpeg", q);
        if (out.type === "image/jpeg" || out.type === "image/webp") {
          if (
            out.size <= target * 1024 ||
            (Math.max(w, h) <= 320 && out.size <= max * 1024)
          )
            return out;
        }
      }
      if (Math.max(w, h) <= 128) throw Error("无法安全压缩，请更换图片");
    }
  } finally {
    if ("close" in bitmap) bitmap.close();
  }
}
