import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";

export const media = (s: string) =>
  /^\/media\/[\w-]+\.(png|jpe?g|webp|avif|gif)$/.test(s)
    ? convertFileSrc("file", "clipping").replace(/\/file$/, s)
    : "";
export const api = <T>(op: string, p: unknown = {}) =>
  invoke<T>("archive", { op, p });
export const report = (err: unknown) => {
  toast.error(String(err), { duration: Infinity, closeButton: true });
};
export async function upload(file: File) {
  if (file.size > 20000000) throw Error("Image exceeds 20 MB.");
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  return api<string>("upload", { data });
}
