export type Kind = "types" | "topics" | "sources" | "platforms";
export type Account = {
  id: string;
  source: string;
  prefix?: string;
  handle: string;
  retired?: boolean;
};
export type Publication = {
  source: string;
  accountId?: string;
  handle?: string;
  url?: string;
  postId: string;
  date: string;
};
export type Config = Record<Kind, string[]> & {
  categoryIds: Record<"types" | "topics", Record<string, string>>;
  accounts?: Account[];
  platformIcons?: Record<string, string>;
  typeIcons: Record<string, string>;
};
export type Library = { library: string; config: Config };
export type Status = "archive" | "work" | "draft" | "trash";
export type Filters = {
  status: Status;
  q: string;
  topicId: string;
  typeId: string;
  lang: string;
  sort: "Added" | "Published";
  page: number;
};
export type Article = {
  id?: number;
  number?: number;
  work?: boolean;
  draftLinks?: number[];
  translator?: "Me" | "Others";
  postStatus?: string;
  translatedPostStatus?: string;
  posts?: Publication[];
  translatedPosts?: Publication[];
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
  subtitle?: string;
  translated: string;
  translatedSubtitle?: string;
  translatedUrl?: string;
  translatedAuthor?: string;
  translatedSource?: string;
  translatedDate?: string;
  translatedHandle?: string;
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
  Other: "und",
};
const symbols: Record<string, string> = {
  News: "📰",
  Interview: "🎙",
  Journal: "📓",
  SNS: "💬",
  Reference: "📚",
  NEWS: "📰",
  INTV: "🎙",
  REVW: "📝",
  JOUR: "📓",
  REF: "📚",
  Other: "📄",
};
export const handleName = (handle: string) => {
  const name = handle.trim().replace(/^@+/, "");
  return name ? `@${name}` : "";
};
export const glyph = (cfg: Config, id: string) =>
  symbols[cfg.typeIcons[id]] ?? "📄";
export const label = (cfg: Config, k: "types" | "topics", id: string) =>
  cfg[k].find((n) => cfg.categoryIds[k][n] === id) ?? "";
export const title = (a: Brief, cfg: Config) =>
  (a.title.trim() ? a.title : "") ||
  (a.typeId === cfg.categoryIds.types.SNS
    ? [a.author, handleName(a.handle ?? "")].filter(Boolean).join(" · ") ||
      "SNS post #" + (a.number ?? "draft")
    : "Untitled draft");
export const blank = (cfg: Config): Article => ({
  typeId: cfg.categoryIds.types[cfg.types[1] ?? "SNS"],
  primaryId: "",
  extraIds: [],
  title: "",
  subtitle: "",
  translated: "",
  translatedSubtitle: "",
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
export const path = (a: Brief) =>
  a.number ? (a.work ? "/works/" : "/articles/") + a.number + "/" : "/";

export function publicationUrl(post: Publication, cfg: Config) {
  const prefix = cfg.accounts?.find(
    (account) => account.id === post.accountId,
  )?.prefix;
  const id = post.postId?.trim();
  if (!id) return "";
  const url = prefix ? prefix + encodeURIComponent(id) : post.url;
  return url && /^https?:\/\//i.test(url) ? url : "";
}
