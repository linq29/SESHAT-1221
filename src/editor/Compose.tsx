import { useEffect, useRef, useState, type RefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { Plus, ArrowLeft, Save, Images } from "lucide-react";
import { Checkbox } from "@/components/retroui/Checkbox";
import { Popover } from "@/components/retroui/Popover";
import { api, media, report, upload } from "../api";
import {
  type Article,
  type Config,
  langs,
} from "../model";
import { Button, Input, Pick, Switch, useDialog } from "../ui";
import { RichText, type ImportImage } from "./RichText";
import { DatePicker } from "./DatePicker";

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
  const [state, status] = useState(a.id ? "Saved" : "New draft"),
    [busy, lock] = useState(false);
  const [duplicate, notice] = useState<number | null>(null);
  const sourceKey = tr ? "translatedSource" : "source";
  const dateKey = tr ? "translatedDate" : "date";
  const urlKey = tr ? "translatedUrl" : "url";
  const url = a[urlKey]?.trim();
  const [sourceModes, setSourceModes] = useState(() => ({
    source: !!initial.source && !cfg.sources.includes(initial.source),
    translatedSource: !!initial.translatedSource && !cfg.sources.includes(initial.translatedSource),
  }));
  const other = sourceModes[sourceKey];
  const [pending, count] = useState(0);
  const { ask, dialog } = useDialog();
  const data = useRef({
    doc: initial,
    version: 0,
    saved: 0,
    timer: 0,
    pending: 0,
    exiting: false,
    cancelling: false,
    queue: Promise.resolve(),
  }).current;
  function change(p: Partial<Article>) {
    data.doc = { ...data.doc, ...p };
    show(data.doc);
    data.version++;
    status("Unsaved");
    clearTimeout(data.timer);
    data.timer = window.setTimeout(() => flush().catch(report), 1050);
  }
  // Serialize snapshots so a late autosave cannot replace newer edits or create a second draft.
  function flush(finish = false) {
    clearTimeout(data.timer);
    const work = data.queue.then(async () => {
      if (data.cancelling || (!finish && data.version === data.saved)) return;
      const version = data.version;
      status("Saving…");
      try {
        const saved = await api<Article>("editSave", {
          session,
          finish,
          article: finish ? { ...data.doc, status: "archive" } : data.doc,
        });
        const { id, revision, created, updated } = saved;
        data.doc =
          version === data.version
            ? saved
            : {
                ...data.doc,
                id,
                revision,
                created,
                updated,
                status: saved.status,
              };
        show(data.doc);
        data.saved = version;
        status(version === data.version ? "Saved" : "Unsaved");
      } catch (e) {
        status("Save failed · " + String(e));
        throw e;
      }
    });
    data.queue = work.catch(() => {});
    return work;
  }
  async function exit(action: "done" | "back" | "cancel" | "quit" | "home") {
    if (data.exiting || data.pending) return;
    data.exiting = true;
    data.cancelling = action === "cancel";
    lock(true);
    try {
      if (data.cancelling) {
        clearTimeout(data.timer);
        await data.queue;
        const restored =
          data.saved && data.doc.id
            ? await api<Article | null>("cancelEdit", {
                id: data.doc.id,
                revision: data.doc.revision,
                session,
              })
            : initial;
        leave(restored ?? initial, translation);
        return;
      }
      await flush(action === "done");
      while (data.saved !== data.version) await flush();
      if (data.pending) return;
      if (action === "quit") await getCurrentWindow().destroy();
      else leave(data.doc, tr, action === "home");
    } catch (e) {
      report(e);
    } finally {
      data.exiting = false;
      data.cancelling = false;
      lock(false);
    }
  }
  useEffect(() => {
    const unlisten = isTauri()
      ? getCurrentWindow().onCloseRequested((e) => {
          e.preventDefault();
          void exit("quit");
        })
      : null;
    return () => {
      clearTimeout(data.timer);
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
        api<number | null>("duplicate", { url, id: a.id })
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
        ? await api<string>("importImage", { url: source })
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
            : key === "translated" || key === "translatedSubtitle" ||
                key === "translatedAuthor" || key === "translatedSource"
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
  const actions = () => (
    <>
      <Button
        variant="outline"
        disabled={busy || !!pending}
        onClick={() => exit("cancel")}
      >
        Cancel
      </Button>
      <Button disabled={busy || !!pending} onClick={() => exit("done")}>
        <Save />
        Done
      </Button>
    </>
  );
  return (
    <>
      <div className="row actions">
        <Button
          variant="outline"
          disabled={busy || !!pending}
          onClick={() => exit("back")}
        >
          <ArrowLeft />
          Back
        </Button>
        <small className="grow text-right wrap-anywhere" role="status">
          {pending ? "Saving images…" : state}
        </small>
        {actions()}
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
          {field(urlKey, tr ? "Translated URL" : "Original URL")}
          {duplicate && (
            <small role="status">URL already saved · #{duplicate}</small>
          )}
          <label>
            Source
            <Pick
              name="Source"
              value={other ? "Other" : (a[sourceKey] ?? "")}
              empty="Select source"
              options={[...cfg.sources, "Other"]}
              change={(source) => {
                setSourceModes({ ...sourceModes, [sourceKey]: source === "Other" });
                change({ [sourceKey]: source === "Other" ? "" : source });
              }}
            />
          </label>
          {other && field(sourceKey, "Other source")}
          {field(tr ? "translatedAuthor" : "author", "Author(s)")}
          {sns && field(tr ? "translatedHandle" : "handle", "Account handle")}
          <DatePicker
            key={dateKey}
            value={a[dateKey] ?? ""}
            change={(date) => change({ [dateKey]: date })}
          />
          <label>
            Primary topic
            <Pick
              name="Primary topic"
              empty="Choose a topic"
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
              Additional topics ({a.extraIds.length})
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
              {cfg.topics.length <= Number(!!a.primaryId) && "No other topics"}
            </Popover.Content>
          </Popover>
          <Button
            variant="outline"
            onClick={() =>
              ask({
                title: "New topic",
                initial: "",
                action: "Add",
                submit: async (name) => {
                  const config = await api<Config>("config", {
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
            New topic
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
        </aside>
      </div>
      <div
        className="row actions justify-end"
        aria-label="Editor footer actions"
      >
        {actions()}
      </div>
      {dialog}
    </>
  );
}
