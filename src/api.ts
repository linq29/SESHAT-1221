import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type {
  Article,
  Brief,
  Config,
  Filters,
  Kind,
  Library,
  Results,
} from "./model";

export type ConfigChange =
  | { old: string; new: string }
  | { order: string[] }
  | { platform: string; icon: string }
  | {
      platform: string;
      handle: string;
      prefix: string;
      accountId?: string;
      retired?: boolean;
    };

type Entry = { id: number };
type Revision = Pick<Article, "id" | "revision">;
type Link = Entry & { target: number };
export type RelatedBrief = Brief & Entry;

// Each operation pairs its response with the arguments sent to Rust.
type Operations = {
  start: [Library | null, []];
  choose: [Library | null, []];
  backup: [boolean, []];
  get: [Article, [Entry]];
  resolve: [Article, [{ kind: "article" | "work"; number: number }]];
  list: [Results, [Filters]];
  duplicate: [number | null, [{ url: string; id?: number }]];
  save: [Article, [Article]];
  editSave: [Article, [{ session: string; finish: boolean; article: Article }]];
  cancelEdit: [Article | null, [Revision & { session: string }]];
  delete: [null, [Revision]];
  comment: [Article, [Revision & { index: number; text: string }]];
  related: [RelatedBrief[], [Entry]];
  relatedSearch: [RelatedBrief[], [Entry & { q: string }]];
  linkCount: [number, [Entry]];
  orderLinks: [null, [Entry & { order: number[] }]];
  relate: [null, [Link]];
  unrelate: [null, [Link]];
  config: [Config, [ConfigChange & { kind: Kind }]];
  upload: [string, [{ data: string }]];
  importImage: [string, [{ url: string }]];
};

export function api<K extends keyof Operations>(
  op: K,
  ...[p]: Operations[K][1]
) {
  return invoke<Operations[K][0]>("archive", { op, p: p ?? {} });
}

export const media = (s: string) =>
  /^\/media\/[\w-]+\.(png|jpe?g|webp|avif|gif)$/.test(s)
    ? convertFileSrc("file", "clipping").replace(/\/file$/, s)
    : "";
export async function upload(file: File) {
  if (file.size > 20000000) throw Error("Image exceeds 20 MB.");
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  return api("upload", { data });
}
