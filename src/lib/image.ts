export async function compress(file: File): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    const ratio = Math.min(1, 1200 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * ratio));
    canvas.height = Math.max(1, Math.round(img.height * ratio));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error("照片压缩失败"))),
        "image/webp",
        0.84,
      ),
    );
  } catch {
    throw Error("无法读取照片，请选择浏览器支持的图片格式");
  } finally {
    URL.revokeObjectURL(url);
  }
}
