import { useEffect, useState } from "react";
import { GripVertical, Trash2 } from "lucide-react";
import { api, type RelatedBrief } from "./api";
import { report } from "./components/WarningDismiss";
import { type Brief, type Config, path, title } from "./model";
import { Button, Input, Tip } from "./ui";

export function RelatedContents({
  id,
  cfg,
  open,
  stage,
  tr,
}: {
  id: number;
  cfg: Config;
  stage?: (ids: number[]) => void;
  open?: (id: number) => void;
  tr: boolean;
}) {
  const [links, setLinks] = useState<RelatedBrief[]>([]);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<RelatedBrief[] | null>(null);
  const [version, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    if (!id) return;
    api("related", { id })
      .then((rows) => {
        if (active) setLinks(rows);
      })
      .catch(report);
    return () => {
      active = false;
    };
  }, [id, version]);
  useEffect(() => {
    let active = true;
    if (!query.trim()) return;
    const timer = setTimeout(() => {
      api("relatedSearch", { id: stage ? 0 : id, q: query })
        .then((rows) => {
          if (active)
            setMatches(
              rows.filter((row) => !links.some((link) => link.id === row.id)),
            );
        })
        .catch(report);
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, query, version, links]);
  async function change(op: "relate" | "unrelate", target: number) {
    setBusy(true);
    try {
      if (stage) {
        const next =
          op === "relate"
            ? [...links, matches!.find((a) => a.id === target)!]
            : links.filter((a) => a.id !== target);
        setLinks(next);
        stage(next.map((a) => a.id));
      } else await api(op, { id, target });
      setQuery("");
      setMatches(null);
      if (!stage) refresh((v) => v + 1);
    } catch (err) {
      report(err);
    } finally {
      setBusy(false);
    }
  }
  const articles = links.filter((a) => !a.work);
  const works = links.filter((a) => a.work);
  async function move(from: number, to: number) {
    if (busy || from === to || to < 0 || to >= articles.length) return;
    const order = articles.map((a) => a.id);
    order.splice(to, 0, ...order.splice(from, 1));
    if (stage) {
      setLinks(order.map((id) => articles.find((a) => a.id === id)!));
      stage(order);
      return;
    }
    setBusy(true);
    try {
      await api("orderLinks", { id, order });
      refresh((v) => v + 1);
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  const caption = (a: Brief) =>
    (a.status === "trash" ? "In Trash · " : "") +
    "#" +
    (a.number ?? "draft") +
    " · " +
    ((tr && a.translated) || title(a, cfg));
  return (
    <section
      className="border-t-2 pt-6 mt-6 grid grid-cols-1 gap-3"
      aria-label="Related contents"
    >
      <h2>RELATED ARTICLES</h2>
      {articles.map((a, i) => (
        <div
          className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3"
          key={a.id}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const from = e.dataTransfer.getData("application/x-article");
            if (from) void move(Number(from), i);
          }}
        >
          <button
            aria-label={"Move " + caption(a)}
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData("application/x-article", String(i))
            }
            onKeyDown={(e) => {
              if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                e.preventDefault();
                void move(i, i + (e.key === "ArrowUp" ? -1 : 1));
              }
            }}
          >
            <GripVertical />
          </button>
          <a
            className="min-w-0 truncate"
            title={caption(a)}
            href={open && a.status !== "trash" ? path(a) : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              if (a.status !== "trash") open?.(a.id);
            }}
          >
            {caption(a)}
          </a>
          <Tip text="Remove">
            <Button
              size="icon"
              variant="ghost"
              disabled={busy}
              aria-label={"Remove link to " + caption(a)}
            onClick={() => change("unrelate", a.id)}
            >
              <Trash2 />
            </Button>
          </Tip>
        </div>
      ))}
      <Input
        type="search"
        aria-label="Find related articles"
        placeholder="Find an article by ID or title…"
        value={query}
        onChange={(e) => {
          setMatches(null);
          setQuery(e.target.value);
        }}
      />
      {query.trim() && matches?.length === 0 && (
        <p>No matching articles to add.</p>
      )}
      {matches?.map((a) => (
        <Button
          key={a.id}
          variant="outline"
          disabled={busy}
          className="min-w-0 max-w-full justify-self-start text-left"
          title={caption(a)}
          onClick={() => change("relate", a.id)}
        >
          <span className="truncate">Add {caption(a)}</span>
        </Button>
      ))}
      {!!works.length && (
        <>
          <h2>REFERENCED BY</h2>
          {works.map((a) => (
            <a
              key={a.id}
              className="truncate"
              title={caption(a)}
              href={a.status !== "trash" ? path(a) : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (a.status !== "trash") open?.(a.id);
              }}
            >
              {caption(a)}
            </a>
          ))}
        </>
      )}
    </section>
  );
}
