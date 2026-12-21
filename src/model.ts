import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";

export type Kind = "types" | "topics" | "sources";
export type Config = Record<Kind, string[]> & {
  categoryIds: Record<"types" | "topics", Record<string, string>>;
  typeIcons: Record<string, string>;
};
export type Library = { library: string; config: Config };
export type Status = "archive" | "draft" | "trash";
export type Article = {
  id?: number;
  revision?: string;
  created?: string;
  updated?: string;
  pin?: string;
  before?: Status;
  status: Status;
  typeId: string;
  primaryId: string;
  extraIds: string[];
  title: string;
  translated: string;
  lang: string;
  author: string;
  handle: string;
  source: string;
  url: string;
  date: string;
  toc: string;
  progress: string;
  cover?: string;
  body: string;
  translation: string;
  comments: { text: string; created: string; edited?: string }[];
};
export type Brief = Omit<Article, "body" | "translation" | "comments">;
export type Results = {
  counts: Record<Status, number>;
  rows: Brief[];
  total: number;
};
export const langs: Record<string, string> = {
  EN: "en",
  JA: "ja",
  ZH: "zh-CN",
  TC: "zh-TW",
  Other: "und",
};
const symbols: Record<string, string> = {
  News: "📰",
  Interview: "🎙",
  Journal: "📓",
  SNS: "💬",
  Reference: "📚",
};
export const glyph = (cfg: Config, id: string) =>
  symbols[cfg.typeIcons[id]] ?? "📄";
export const label = (cfg: Config, k: "types" | "topics", id: string) =>
  cfg[k].find((n) => cfg.categoryIds[k][n] === id) ?? "";
export const title = (a: Brief, cfg: Config) =>
  (a.title.trim() ? a.title : "") ||
  (a.typeId === cfg.categoryIds.types.SNS
    ? [a.author, a.handle].filter(Boolean).join(" · ") || "SNS post #" + a.id
    : "Untitled draft");
export const blank = (cfg: Config): Article => ({
  typeId: cfg.categoryIds.types[cfg.types[1] ?? "SNS"],
  primaryId: "",
  extraIds: [],
  title: "",
  translated: "",
  body: "",
  translation: "",
  author: "",
  handle: "",
  url: "",
  source: "",
  lang: "EN",
  date: "",
  toc: "Auto",
  progress: "Untranslated",
  status: "draft",
  comments: [],
});
export const path = (id: number) => "/articles/" + id + "/";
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
