import { account, cloud } from "./client";
import { inspect, type Quality } from "../lib/imageCodec";
import { compress } from "../lib/image";
export interface ImageRef {
  path: string;
  hash: string;
  size: number;
  width: number;
  height: number;
  type: string;
}
export const bucket = () => cloud!.storage.from("menu-photos");
export async function digest(blob: Blob) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
}
export async function upload(
  id: string,
  source: Blob,
  quality: Quality,
  previous?: ImageRef,
) {
  let hash = await digest(source);
  if (previous?.hash === hash) return { ref: previous, blob: source };
  const blob = await compress(source, quality);
  if (blob !== source) hash = await digest(blob);
  const { width, height } = await inspect(blob),
    path = [
      account!.id,
      id,
      hash + (blob.type === "image/webp" ? ".webp" : ".jpg"),
    ].join("/");
  if (previous?.path !== path) {
    const { data: exists, error: lookup } = await bucket().exists(path);
    if (
      lookup &&
      Number(lookup.status) !== 404 &&
      Number(lookup.statusCode) !== 404
    )
      throw Error("云端照片查询失败，请检查存储策略");
    if (!exists) {
      const { error } = await bucket().upload(path, blob, {
        contentType: blob.type,
        upsert: false,
      });
      if (error && !(await bucket().exists(path)).data)
        throw Error("照片上传失败，本地照片已保留");
    }
  }
  return {
    ref: { path, hash, width, height, size: blob.size, type: blob.type },
    blob,
  };
}
export async function download(id: string, image: ImageRef, local?: Blob) {
  if (
    !image.path.startsWith(account!.id + "/" + id + "/") ||
    image.size > 512000
  )
    throw Error("云端照片路径或大小无效");
  if (local && (await digest(local)) === image.hash) return local;
  const { data, error } = await bucket().download(image.path);
  if (
    error ||
    !data ||
    data.size !== image.size ||
    (await digest(data)) !== image.hash
  )
    throw Error("照片下载或校验失败，本地数据已保留");
  return data;
}
export async function inventory() {
  const entries: { path: string; size: number; created: string }[] = [];
  async function scan(folder: string) {
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await bucket().list(folder, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw Error("无法读取云端图片用量");
      for (const item of data) {
        const path = folder + "/" + item.name;
        if (item.id)
          entries.push({
            path,
            size: Number(item.metadata?.size ?? 0),
            created: item.created_at ?? "",
          });
        else await scan(path);
      }
      if (data.length < 100) break;
    }
  }
  await scan(account!.id);
  return entries;
}
