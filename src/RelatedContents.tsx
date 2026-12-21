import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { api, report } from "./api";
import { type Brief, type Config, path, title } from "./model";
import { Button, Input, Tip } from "./ui";

export function RelatedContents({
  id,
  cfg,
  open,
  tr,
}: {
  id: number;
  cfg: Config;
  open: (id: number) => void;
  tr: boolean;
}) {
  const [links, setLinks] = useState<Brief[]>([]);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Brief[] | null>(null);
  const [version, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api<Brief[]>("related", { id })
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
      api<Brief[]>("relatedSearch", { id, q: query })
        .then((rows) => {
          if (active) setMatches(rows);
        })
        .catch(report);
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, query, version]);
  async function change(op: "relate" | "unrelate", target: number) {
    setBusy(true);
    try {
      await api(op, { id, target });
      setQuery("");
      setMatches(null);
      refresh((v) => v + 1);
    } catch (err) {
      report(err);
    } finally {
      setBusy(false);
    }
  }
  const caption = (a: Brief) =>
    "#" + a.id + " · " + ((tr && a.translated) || title(a, cfg));
  return (
    <section
      className="border-t-2 pt-6 mt-6 grid grid-cols-1 gap-3"
      aria-label="Related contents"
    >
      <h2>RELATED CONTENTS</h2>
      {links.map((a) => (
        <div
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"
          key={a.id}
        >
          <a
            className="min-w-0 truncate"
            title={caption(a)}
            href={path(a.id!)}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              open(a.id!);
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
              onClick={() => change("unrelate", a.id!)}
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
          onClick={() => change("relate", a.id!)}
        >
          <span className="truncate">Add {caption(a)}</span>
        </Button>
      ))}
    </section>
  );
}
