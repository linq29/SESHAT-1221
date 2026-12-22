import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import {
  FolderOpen,
  Settings2,
  Download,
  Plus,
  Layers,
  ArrowUp,
} from "lucide-react";
import { toast } from "sonner";
import { Tooltip } from "@/components/retroui/Tooltip";
import { Toaster } from "@/components/retroui/Sonner";
import { Button } from "./ui";
import { Archive, filters } from "./Archive";
const Compose = lazy(() =>
  import("./editor/Compose").then((m) => ({ default: m.Compose })),
);
import { Reader } from "./Reader";
import { Settings } from "./Settings";
import { api, report } from "./api";
import { type Article, type Library, type Config, blank, path } from "./model";
import "./style.css";

function App() {
  const [library, setLibrary] = useState<Library>();
  const [settings, manage] = useState(false);
  const [f, set] = useState(filters);
  const [article, show] = useState<Article>();
  const [editing, edit] = useState(false);
  const [tr, toggle] = useState(false);
  const [loading, wait] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const editorHome = useRef<(() => void) | null>(null);
  function view(a?: Article, editor = false, translation = false) {
    show(a);
    edit(editor);
    toggle(translation);
    history.replaceState(null, "", a?.id ? path(a) : "/");
    scrollTo(0, 0);
  }
  async function open(id: number, draft = false) {
    try {
      const a = await api<Article>("get", { id });
      view(a, draft && a.status === "draft");
    } catch (err) {
      report(err);
    }
  }
  async function choose(start = false) {
    wait(true);
    try {
      const info = await api<Library | null>(start ? "start" : "choose");
      if (info) {
        setLibrary(info);
        set(filters);
        const match =
          start && location.pathname.match(/^\/(articles|works)\/(\d+)\/?$/);
        if (match)
          view(
            await api<Article>("resolve", {
              kind: match[1] === "works" ? "work" : "article",
              number: Number(match[2]),
            }),
          );
        else view();
      }
    } catch (err) {
      report(err);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void choose(true);
  }, []);
  useEffect(() => {
    const track = () => setScrolled(window.scrollY > 100);
    window.addEventListener("scroll", track, { passive: true });
    track();
    return () => window.removeEventListener("scroll", track);
  }, []);
  if (!library)
    return (
      <main className="panel my-24! max-w-lg grid gap-6">
        <h1>SESHAT-1221</h1>Open your library or select an empty folder to start
        collecting.
        <Button disabled={loading} onClick={() => choose()}>
          <FolderOpen />
          Choose library
        </Button>
      </main>
    );
  const cfg = library.config;
  function archiveHome() {
    set(filters);
    view();
  }
  function configure(config: Config) {
    setLibrary({ ...library!, config });
  }
  async function backup() {
    const id = toast.loading("Preparing backup…");
    try {
      if (await api<boolean>("backup")) toast.success("Backup saved");
    } catch (err) {
      report(err);
    } finally {
      toast.dismiss(id);
    }
  }
  return (
    <>
      <header>
        <div className="row">
          <a
            className="brand"
            href="/"
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              if (editing && editorHome.current) editorHome.current();
              else archiveHome();
            }}
          >
            <Layers />
            SESHAT-1221
          </a>
          <Button
            variant="ghost"
            className="max-w-52"
            disabled={editing || loading}
            title="Choose library"
            onClick={() => choose()}
          >
            <FolderOpen />
            <span className="truncate">{library.library}</span>
          </Button>
          <div className="grow" />
          {!editing && (
            <>
              <Button variant="ghost" onClick={() => manage(true)}>
                <Settings2 />
                Settings
              </Button>
              <Button variant="ghost" onClick={backup}>
                <Download />
                Backup
              </Button>
              <Button onClick={() => view(blank(cfg), true)}>
                <Plus />
                Scribe
              </Button>
              <Button
                onClick={() =>
                  view(
                    {
                      ...blank(cfg),
                      work: true,
                      postStatus: "Unpublished",
                      translatedPostStatus: "Unpublished",
                    },
                    true,
                  )
                }
              >
                <Plus /> Compose
              </Button>
            </>
          )}
        </div>
      </header>
      <main>
        {!article ? (
          <Archive cfg={cfg} f={f} set={set} open={open} />
        ) : editing ? (
          <Suspense fallback={<p>Opening editor…</p>}>
            <Compose
              initial={article}
              translation={tr}
              cfg={cfg}
              configure={configure}
              goHome={editorHome}
              leave={(a, t, home) => {
                if (home) archiveHome();
                else if (a.status === "draft") {
                  if (a.id) set({ ...filters, status: "draft" });
                  view();
                } else {
                  set({ ...filters, status: a.status });
                  view(a, false, t);
                }
              }}
            />
          </Suspense>
        ) : (
          <Reader
            key={article.id}
            openArticle={open}
            a={article}
            cfg={cfg}
            tr={tr}
            switchTo={toggle}
            home={() => view()}
            edit={() => view(article, true, tr)}
            update={show}
          />
        )}
      </main>
      {scrolled && (
        <Button
          className="page-top"
          size="sm"
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                .matches
                ? "instant"
                : "smooth",
            })
          }
        >
          <ArrowUp />
          Page Top
        </Button>
      )}
      {settings && (
        <Settings
          cfg={cfg}
          update={(config) => {
            configure(config);
            if (article?.id)
              api<Article>("get", { id: article.id }).then(show).catch(report);
            set({
              ...f,
              page: 0,
              typeId: Object.values(config.categoryIds.types).includes(f.typeId)
                ? f.typeId
                : "",
              topicId: Object.values(config.categoryIds.topics).includes(
                f.topicId,
              )
                ? f.topicId
                : "",
            });
          }}
          close={() => manage(false)}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <Tooltip.Provider>
    <App />
    <Toaster position="bottom-center" />
  </Tooltip.Provider>,
);
