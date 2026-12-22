import { useEffect, useState, useMemo, useRef } from "react";
import {
  ArrowLeft,
  Pin,
  Trash2,
  FilePenLine,
  Undo,
  ExternalLink,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, media } from "./api";
import { report } from "./components/WarningDismiss";
import {
  type Article,
  type Config,
  langs,
  glyph,
  label,
  title,
  handleName,
  publicationUrl,
} from "./model";
import { RelatedContents } from "./RelatedContents";
import { content } from "./content";
import { Badge, Button, Switch, useDialog } from "./ui";
import { Textarea } from "@/components/retroui/Textarea";
const stamp = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
export function Reader({
  a,
  cfg,
  tr,
  openArticle,
  switchTo,
  home,
  edit,
  update,
}: {
  a: Article;
  cfg: Config;
  tr: boolean;
  openArticle: (id: number) => void;
  switchTo: (t: boolean) => void;
  home: () => void;
  edit: () => void;
  update: (a: Article) => void;
}) {
  const lang = tr ? "zh-CN" : langs[a.lang],
    trash = a.status === "trash";
  const { ask, dialog } = useDialog();
  const [index, select] = useState(-1),
    [note, write] = useState(""),
    [active, highlight] = useState(0);
  const prose = useRef<HTMLDivElement>(null),
    box = useRef<HTMLTextAreaElement>(null);
  const raw = tr ? a.translation : a.body;
  const subtitle = tr ? a.translatedSubtitle : a.subtitle;
  const sns = a.typeId === cfg.categoryIds.types.SNS;
  const hasTranslation = !!(
    a.translated ||
    a.translatedSubtitle ||
    a.translatedPosts?.length ||
    a.translatedUrl ||
    a.translatedDate ||
    a.translatedSource ||
    a.translatedAuthor?.trim() ||
    (a.translation && a.translation !== "<p></p>")
  );
  const author = tr
    ? hasTranslation
      ? a.translator === "Me"
        ? "Me"
        : a.translatedAuthor?.trim() || "Unknown"
      : ""
    : a.author?.trim();
  const posts = (tr ? a.translatedPosts : a.posts) ?? [];
  const postStatus = tr ? a.translatedPostStatus : a.postStatus;
  const handle = tr ? a.translatedHandle : a.handle;
  const source = (tr ? a.translatedSource : a.source)?.trim();
  const date = (tr ? a.translatedDate : a.date)?.trim();
  const url = (tr ? a.translatedUrl : a.url)?.trim();
  const credit = [author, sns && handleName(handle ?? "")]
    .filter(Boolean)
    .join(" · ");
  const creditInTitle = !tr && sns && !a.title.trim();
  const showCredit = creditInTitle ? "" : credit;
  const heading = tr
    ? a.translated ||
      a.title.trim() ||
      (sns ? "SNS post #" + a.number : "Untitled draft")
    : title(a, cfg);
  const { html, heads } = useMemo(() => {
    const wrap = content(raw, true);
    const heads = Array.from(
      wrap.querySelectorAll("h2,h3,h4,h5,h6"),
      (h, i) => {
        h.id = "section-" + i;
        return { id: h.id, text: h.textContent, level: +h.tagName[1] };
      },
    );
    return { html: { __html: wrap.innerHTML }, heads };
  }, [raw]);
  const toc = a.toc !== "Off" && heads.length >= (a.toc === "Always" ? 1 : 2);
  function jump(id: string, smooth = true) {
    const node = document.getElementById(id);
    if (!node) return;
    const grid = prose.current!.closest<HTMLElement>(".reading")!;
    const extra = Math.ceil(
      node.getBoundingClientRect().top +
        scrollY -
        35 +
        innerHeight -
        document.documentElement.scrollHeight,
    );
    if (extra > 0)
      grid.style.paddingBottom =
        parseFloat(getComputedStyle(grid).paddingBottom) + extra + "px";
    history.replaceState(null, "", "#" + id);
    node.scrollIntoView({
      behavior:
        smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "instant",
    });
  }
  useEffect(() => {
    if (!toc) return;
    const nodes = heads.map((h) => document.getElementById(h.id)!);
    const track = () =>
      highlight(
        Math.max(
          0,
          nodes.findLastIndex((el) => el.getBoundingClientRect().top <= 36),
        ),
      );
    if (location.hash) jump(location.hash.slice(1), false);
    track();
    window.addEventListener("scroll", track);
    return () => window.removeEventListener("scroll", track);
  }, [heads, toc, tr]);
  async function save(p: Partial<Article>) {
    const result = await api("save", { ...a, ...p });
    if (result.status === "trash") home();
    else update(result);
  }
  async function comment(i: number, text: string) {
    update(
      await api("comment", {
        id: a.id,
        revision: a.revision,
        index: i,
        text,
      }),
    );
    select(-1);
    write("");
  }
  return (
    <>
      <div className="actions row">
        <Button variant="ghost" onClick={home}>
          <ArrowLeft />
          {a.work ? "My work" : "Archive"}
        </Button>
        <div className="grow" />
        {trash ? (
          <>
            <Button
              onClick={() =>
                save({ status: a.before ?? "draft" }).catch(report)
              }
            >
              <Undo />
              Restore
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                if (a.id === undefined) return;
                return api("linkCount", { id: a.id })
                  .then((count) =>
                    ask({
                      title:
                        "Permanently delete this entry, its comments and " +
                        count +
                        " links?",
                      action: "Delete permanently",
                      submit: async () => {
                        await api("delete", a);
                        home();
                      },
                    }),
                  )
                  .catch(report);
              }}
            >
              <Trash2 />
              Delete permanently
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              onClick={() =>
                save({ pin: a.pin ? "" : new Date().toISOString() }).catch(
                  report,
                )
              }
            >
              <Pin />
              {a.pin ? "Unpin" : "Pin"}
            </Button>
            <Button
              variant="outline"
              onClick={() => save({ status: "trash" }).catch(report)}
            >
              <Trash2 />
              Trash
            </Button>
            <Button onClick={edit}>
              <FilePenLine />
              Edit
            </Button>
          </>
        )}
      </div>
      <div className="reading" lang={lang}>
        <article lang={lang} className="panel">
          <div className="row">
            <span className="symbol">{glyph(cfg, a.typeId)}</span>
            <small>
              {label(cfg, "types", a.typeId)} / {a.lang} ·{" "}
              {a.work ? "Work " : ""}
              {a.number ? "#" + a.number : "Draft"}
            </small>
            <div className="grow" />
            {(tr ||
              !!a.translatedPosts?.length ||
              a.translatedPostStatus === "Published" ||
              a.translated ||
              a.translatedSubtitle ||
              a.translatedAuthor?.trim() ||
              a.translatedSource?.trim() ||
              a.translatedUrl?.trim() ||
              a.translatedDate?.trim() ||
              a.translatedHandle?.trim() ||
              (a.translation && a.translation !== "<p></p>")) && (
              <Switch
                items={{ original: "Original", translation: "Translation" }}
                value={tr ? "translation" : "original"}
                change={(s) => {
                  history.replaceState(null, "", location.pathname);
                  scrollTo(0, 0);
                  switchTo(s === "translation");
                }}
              />
            )}
          </div>
          <h1>{heading}</h1>
          {subtitle && <p className="subtitle">{subtitle}</p>}
          {a.work && postStatus === "Published" && posts.length > 0 && (
            <div className="grid gap-2 mb-4">
              {posts.map((post, i) => {
                const link = publicationUrl(post, cfg);
                return (
                  <div className="row reader-meta" key={i}>
                    {link && post.source && (
                      <Button
                        variant="link"
                        size="sm"
                        onClick={() => openUrl(link).catch(report)}
                      >
                        <ExternalLink /> Source
                      </Button>
                    )}
                    {(post.handle || post.source) && (
                      <span>
                        Published
                        {post.handle && (
                          <>
                            {" "}
                            as <strong>{post.handle}</strong>
                          </>
                        )}
                        {post.source && (
                          <>
                            {" "}
                            at <strong>{post.source}</strong>
                          </>
                        )}
                      </span>
                    )}
                    {post.date && (
                      <time className="article-date" dateTime={post.date}>
                        {post.date}
                      </time>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {a.work && tr && author && (
            <p className="mb-4">Translated by <span>{author}</span></p>
          )}
          {!a.work && (url || showCredit || source || date) && (
            <div className="row reader-meta mb-4">
              {url && (
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => openUrl(url).catch(report)}
                >
                  <ExternalLink />
                  Source
                </Button>
              )}
              {showCredit && <span>{showCredit}</span>}
              {source && <strong>{source}</strong>}
              {date && (
                <time className="article-date" dateTime={date}>
                  {date}
                </time>
              )}
            </div>
          )}
          <div className="row">
            {[a.primaryId, ...a.extraIds].filter(Boolean).map((id) => (
              <Badge
                key={id}
                className="tag-chip max-w-full wrap-anywhere"
                variant={id === a.primaryId ? "surface" : "outline"}
              >
                {label(cfg, "topics", id)}
              </Badge>
            ))}
          </div>
          {a.cover && (
            <img className="cover" src={media(a.cover)} alt="Cover" />
          )}
          <div
            ref={prose}
            className={sns ? "prose sns-prose" : "prose"}
            onClick={(e) => {
              const link = (e.target as Element).closest("a");
              if (link) {
                e.preventDefault();
                if (/^(https?:|mailto:)/i.test(link.href))
                  openUrl(link.href).catch(report);
              }
            }}
            dangerouslySetInnerHTML={html}
          />
          <section className="comments border-t-2 pt-6 grid gap-4" lang="zh-CN">
            <h2>Comments ({a.comments.length})</h2>
            {a.comments.map((c, i) => (
              <div key={c.created}>
                <small>
                  {stamp(c.created)}
                  {c.edited && " · Edited " + stamp(c.edited)}
                </small>
                <p className="comment-text">{c.text}</p>
                {!trash && (
                  <div className="row">
                    <Button
                      variant="link"
                      size="sm"
                      onClick={() => {
                        select(i);
                        write(c.text);
                        box.current?.focus();
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="link"
                      size="sm"
                      onClick={() =>
                        ask({
                          title: "Delete comment?",
                          action: "Delete",
                          submit: () => comment(i, ""),
                        })
                      }
                    >
                      Delete
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {!trash && (
              <>
                <Textarea
                  ref={box}
                  value={note}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                    write(e.target.value)
                  }
                  placeholder="Write a private comment…"
                />
                <Button
                  className="justify-self-start"
                  disabled={!note.trim()}
                  onClick={() => comment(index, note.trim()).catch(report)}
                >
                  {index < 0 ? "Post comment" : "Save comment"}
                </Button>
              </>
            )}
          </section>
          {!trash && a.status !== "draft" && a.id && (
            <RelatedContents id={a.id} cfg={cfg} open={openArticle} tr={tr} />
          )}
        </article>
        {toc && (
          <nav>
            <details open>
              <summary>Contents</summary>
              {heads.map((h, i) => (
                <a
                  key={h.id}
                  className={active === i ? "bg-primary" : ""}
                  style={{ paddingLeft: 10 + (h.level - 2) * 12 }}
                  href={"#" + h.id}
                  onClick={(e) => {
                    e.preventDefault();
                    jump(h.id);
                  }}
                >
                  {h.text}
                </a>
              ))}
            </details>
          </nav>
        )}
      </div>
      {dialog}
    </>
  );
}
