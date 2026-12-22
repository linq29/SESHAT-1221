import { useEffect, useRef, useState, type RefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { Plus, Save, Images, Check, Trash2, ArrowLeft } from "lucide-react";
import { Checkbox } from "@/components/retroui/Checkbox";
import { Popover } from "@/components/retroui/Popover";
import { api, media, upload } from "../api";
import { report } from "../components/WarningDismiss";
import { type Article, type Config, langs, label } from "../model";
import { Badge, Button, Input, Modal, Pick, Switch, useDialog } from "../ui";
import { RichText, type ImportImage } from "./RichText";
import { Suggestions, Publications } from "../Publishing";
import { RelatedContents } from "../RelatedContents";
import { DatePicker } from "./DatePicker";

function contentIssues(error: unknown) {
  const [heading, ...issues] = (
    error instanceof Error ? error.message : String(error)
  ).split("\n");
  return heading === "Content warning" && issues.length ? issues : null;
}

export function Compose({
  initial,
  cfg,
  configure,
  translation,
  leave,
  goHome,
}: {
  initial: Article;
  cfg: Config;
  configure: (c: Config) => void;
  translation: boolean;
  leave: (a: Article, tr: boolean, home?: boolean) => void;
  goHome: RefObject<(() => void) | null>;
}) {
  const [a, show] = useState(initial),
    [tr, toggle] = useState(translation);
  const [session] = useState(() =>
    crypto.getRandomValues(new Uint32Array(4)).join("-"),
  );
  const [busy, lock] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [duplicate, notice] = useState<number | null>(null);
  const sourceKey = tr ? "translatedSource" : "source";
  const dateKey = tr ? "translatedDate" : "date";
  const urlKey = tr ? "translatedUrl" : "url";
  const url = a[urlKey]?.trim();
  const [pending, count] = useState(0);
  const { ask, dialog } = useDialog();
  const [saved, remember] = useState(initial);
  const [prompt, confirm] = useState<
    "discard" | "done" | "home" | "back" | "quit" | null
  >(null);
  const [failed, setFailed] = useState(false);
  const data = useRef({ pending: 0, locked: false }).current;
  const dirty = JSON.stringify(a) !== JSON.stringify(saved);
  function change(p: Partial<Article>) {
    setFailed(false);
    show((current) => ({ ...current, ...p }));
  }
  async function act(
    action: "save" | "finish" | "draft" | "discard" | "leave",
  ) {
    if (data.locked || data.pending) return;
    data.locked = true;
    lock(true);
    setFailed(false);
    confirm(null);
    try {
      let result = saved;
      if (action === "discard") {
        result =
          saved !== initial && saved.id
            ? ((await api("cancelEdit", {
                session,
                id: saved.id,
                revision: saved.revision,
              })) ?? initial)
            : initial;
      } else if (action !== "leave") {
        const finish = action === "finish";
        const article: Article = finish
          ? { ...a, status: a.work ? "work" : "archive" }
          : a;
        result = await api("editSave", { session, finish, article });
        remember(result);
        if (action === "save") {
          show(result);
          return;
        }
      }
      if (prompt === "quit") await getCurrentWindow().destroy();
      else
        leave(
          result,
          action === "discard" ? translation : tr,
          prompt === "home",
        );
    } catch (error) {
      setFailed(true);
      const issues = contentIssues(error);
      if (issues) setWarnings(issues);
      else report("Save failed · " + String(error));
    } finally {
      data.locked = false;
      lock(false);
    }
  }
  function exit(action: "done" | "home" | "back" | "quit") {
    if (data.locked || data.pending || prompt) return;
    if (dirty) confirm(action);
    else if (action === "quit") void getCurrentWindow().destroy();
    else if (action === "home") leave(saved, tr, true);
    else if (action === "back") leave(saved, tr);
    else void act(a.status === "draft" ? "finish" : "leave");
  }
  const onQuit = useRef(() => exit("quit"));
  onQuit.current = () => exit("quit");
  useEffect(() => {
    const unlisten = isTauri()
      ? getCurrentWindow().onCloseRequested((e) => {
          e.preventDefault();
          onQuit.current();
        })
      : null;
    return () => {
      unlisten?.then((fn) => fn());
    };
  }, []);
  useEffect(() => {
    goHome.current = () => {
      void exit("home");
    };
    return () => {
      goHome.current = null;
    };
  });
  useEffect(() => {
    let active = true;
    notice(null);
    const timer = setTimeout(() => {
      if (url)
        api("duplicate", { url, id: a.id })
          .then((id) => {
            if (active) notice(id);
          })
          .catch(report);
    }, 400);
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [url, a.id]);
  const add: ImportImage = async (source) => {
    count(++data.pending);
    try {
      return typeof source === "string"
        ? await api("importImage", { url: source })
        : await upload(source);
    } catch (err) {
      report("Image not saved. " + String(err));
    } finally {
      count(--data.pending);
    }
  };
  const sns = a.typeId === cfg.categoryIds.types.SNS;
  const field = (
    key:
      | "title"
      | "subtitle"
      | "translated"
      | "translatedSubtitle"
      | "translatedUrl"
      | "translatedAuthor"
      | "translatedSource"
      | "translatedHandle"
      | "url"
      | "source"
      | "author"
      | "handle",
    name: string,
  ) => (
    <label>
      {name}
      <Input
        lang={
          key === "title" || key === "subtitle"
            ? langs[a.lang]
            : key === "translated" ||
                key === "translatedSubtitle" ||
                key === "translatedAuthor" ||
                key === "translatedSource"
              ? "zh-CN"
              : "en"
        }
        value={a[key] ?? ""}
        placeholder={key === "title" && sns ? "Optional for SNS" : name}
        onChange={(e) => change({ [key]: e.target.value })}
      />
    </label>
  );
  const pick = (
    key: "lang" | "toc" | "progress",
    name: string,
    options: string[],
  ) => (
    <label>
      {name}
      <Pick
        name={name}
        options={options}
        value={a[key]}
        change={(s) => change({ [key]: s })}
      />
    </label>
  );
  return (
    <>
      <div className="row actions editor-actions">
        <Button
          variant="outline"
          disabled={busy || !!pending}
          onClick={() => exit("back")}
        >
          <ArrowLeft /> Back
        </Button>
        <small role="status" className="grow text-right text-muted-foreground">
          {pending
            ? "SAVING IMAGES…"
            : busy
              ? "SAVING…"
              : failed
                ? "SAVE FAILED"
                : dirty
                  ? "UNSAVED CHANGES"
                  : "SAVED"}
        </small>
        <Button disabled={busy || !!pending} onClick={() => act("save")}>
          <Save />
          Save
        </Button>
        <Button
          className="bg-[#ff827a] hover:bg-[#f76860]"
          disabled={busy || !!pending}
          onClick={() => confirm("discard")}
        >
          <Trash2 /> Discard
        </Button>
        <Button disabled={busy || !!pending} onClick={() => exit("done")}>
          <Check /> Done
        </Button>
      </div>
      <div className="compose" inert={busy}>
        <section className="panel paper">
          <Switch
            value={tr ? "translation" : "original"}
            change={(s) => toggle(s === "translation")}
            items={{ original: "Original", translation: "Translation" }}
          />
          <div className="my-5 grid gap-3">
            {tr
              ? field("translated", "Translated title")
              : field("title", "Original title")}
            {tr
              ? field("translatedSubtitle", "Translated subtitle")
              : field("subtitle", "Subtitle")}
          </div>
          <RichText
            hidden={tr}
            sns={sns}
            lang={langs[a.lang]}
            initial={initial.body}
            change={(body) => change({ body })}
            add={add}
          />
          <RichText
            hidden={!tr}
            sns={sns}
            lang="zh-CN"
            initial={initial.translation}
            change={(translation) => change({ translation })}
            add={add}
          />
        </section>
        <aside className="panel grid gap-5 content-start">
          <h2>Details</h2>
          <label>
            Type
            <Pick
              name="Type"
              value={a.typeId}
              options={cfg.types}
              cfg={cfg}
              kind="types"
              change={(typeId) => change({ typeId })}
            />
          </label>
          {pick("lang", "Language", Object.keys(langs))}
          {a.work ? (
            <Publications
              key={dateKey}
              a={a}
              cfg={cfg}
              tr={tr}
              change={change}
            />
          ) : (
            <>
              {field(urlKey, tr ? "Translated URL" : "Original URL")}
              {duplicate && (
                <small role="status">URL already saved · #{duplicate}</small>
              )}
              <Suggestions
                key={sourceKey}
                label="Source"
                cfg={cfg}
                value={a[sourceKey] ?? ""}
                change={(value) => change({ [sourceKey]: value })}
              />
              {!tr && field("author", "Author(s)")}
              {sns &&
                field(tr ? "translatedHandle" : "handle", "Account handle")}
              <DatePicker
                key={dateKey}
                value={a[dateKey] ?? ""}
                change={(date) => change({ [dateKey]: date })}
              />
            </>
          )}
          {tr && (
            <>
              <label>
                Translator
                <Pick
                  name="Translator"
                  options={["Me", "Others"]}
                  value={a.translator ?? "Others"}
                  change={(value) =>
                    change({ translator: value === "Me" ? "Me" : "Others" })
                  }
                />
              </label>
              {a.translator !== "Me" &&
                field("translatedAuthor", "Translator name")}
            </>
          )}
          <label>
            Primary tag
            <Pick
              name="Primary tag"
              empty="Choose a tag"
              value={a.primaryId}
              options={cfg.topics}
              cfg={cfg}
              kind="topics"
              change={(primaryId) =>
                change({
                  primaryId,
                  extraIds: a.extraIds.filter((id) => id !== primaryId),
                })
              }
            />
          </label>
          <Popover>
            <Popover.Trigger render={<Button variant="outline" />}>
              Additional tags ({a.extraIds.length})
            </Popover.Trigger>
            <Popover.Content className="max-h-72 overflow-auto">
              {cfg.topics
                .filter((n) => cfg.categoryIds.topics[n] !== a.primaryId)
                .map((n) => {
                  const id = cfg.categoryIds.topics[n];
                  return (
                    <label className="row py-1" key={id}>
                      <Checkbox
                        checked={a.extraIds.includes(id)}
                        onCheckedChange={(checked) =>
                          change({
                            extraIds: checked
                              ? [...a.extraIds, id]
                              : a.extraIds.filter((t) => t !== id),
                          })
                        }
                      />
                      {n}
                    </label>
                  );
                })}
              {cfg.topics.length <= Number(!!a.primaryId) && "No other tags"}
            </Popover.Content>
          </Popover>
          {a.extraIds.length > 0 && (
            <div
              className="flex flex-wrap gap-2.5 px-0.5"
              aria-label="Selected additional tags"
            >
              {a.extraIds.map((id) => (
                <Badge
                  key={id}
                  size="sm"
                  variant="surface"
                  className="tag-chip max-w-full wrap-anywhere"
                >
                  {label(cfg, "topics", id)}
                </Badge>
              ))}
            </div>
          )}
          <Button
            variant="outline"
            onClick={() =>
              ask({
                title: "New tag",
                initial: "",
                action: "Add",
                submit: async (name) => {
                  const config = await api("config", {
                    kind: "topics",
                    old: "",
                    new: name,
                  });
                  configure(config);
                  const id = config.categoryIds.topics[name];
                  change(
                    a.primaryId
                      ? { extraIds: [...a.extraIds, id] }
                      : { primaryId: id },
                  );
                },
              })
            }
          >
            <Plus />
            New tag
          </Button>
          {pick("progress", "Translation status", [
            "Untranslated",
            "In Progress",
            "Translated",
            "Reviewed",
            "Not Required",
          ])}
          {pick("toc", "Table of contents", ["Auto", "Always", "Off"])}
          <Button
            variant="outline"
            onClick={() => document.getElementById("cover")?.click()}
          >
            <Images />
            Choose cover
          </Button>
          <input
            type="file"
            id="cover"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f)
                void add(f).then((cover) => {
                  if (cover) change({ cover });
                });
              e.target.value = "";
            }}
          />
          {a.cover && (
            <>
              <img src={media(a.cover)} alt="Cover" />
              <Button variant="ghost" onClick={() => change({ cover: "" })}>
                Remove cover
              </Button>
            </>
          )}
          {a.status === "draft" && (
            <RelatedContents
              id={initial.id ?? 0}
              stage={(draftLinks) => change({ draftLinks })}
              cfg={cfg}
              tr={tr}
            />
          )}
        </aside>
      </div>
      {prompt && (
        <Modal
          title={
            prompt === "discard"
              ? "Discard everything?"
              : "Looks like there are unsaved changes."
          }
          close={() => confirm(null)}
        >
          {prompt === "discard" && (
            <p>
              {initial.id
                ? "This will restore the version you opened."
                : "This will discard this article, including any draft saved during this session."}
            </p>
          )}
          <div className="row dialog-actions">
            {prompt === "discard" ? (
              <Button onClick={() => act("discard")}>Yes</Button>
            ) : (
              <>
                {a.status === "draft" && (
                  <Button onClick={() => act("draft")}>Save as draft</Button>
                )}
                {(a.status !== "draft" || prompt !== "done") && (
                  <Button variant="outline" onClick={() => act("leave")}>
                    Exit anyway
                  </Button>
                )}
                {prompt === "done" && (
                  <Button onClick={() => act("finish")}>Save and exit</Button>
                )}
                {prompt !== "done" && a.status !== "draft" && (
                  <Button onClick={() => act("draft")}>Save and exit</Button>
                )}
              </>
            )}
            <Button variant="outline" onClick={() => confirm(null)}>
              I'm not done
            </Button>
          </div>
        </Modal>
      )}
      {warnings.length > 0 && (
        <Modal
          title="Content warning"
          timedWarning
          close={() => setWarnings([])}
        >
          <ul className="list-disc space-y-1 pl-5">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          <div className="row dialog-actions">
            <Button onClick={() => setWarnings([])}>Keep editing</Button>
          </div>
        </Modal>
      )}
      {dialog}
    </>
  );
}
