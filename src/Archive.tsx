import { useEffect, useState } from "react";
import {
  Archive as Box,
  FilePenLine,
  BookOpen,
  Trash2,
  Search,
  Pin,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { api } from "./api";
import { report } from "./components/WarningDismiss";
import {
  type Config,
  type Filters,
  type Results,
  type Status,
  title,
  glyph,
  langs,
  label,
  path,
} from "./model";
import { Table } from "@/components/retroui/Table";
import { Badge, Button, Input, Pick, Switch, Tip } from "./ui";
export const filters: Filters = {
  status: "archive",
  q: "",
  topicId: "",
  typeId: "",
  lang: "",
  sort: "Added",
  page: 0,
};
const pageSize = 40;
const added = new Intl.DateTimeFormat("sv-SE");
function Pagination({
  page,
  total,
  go,
}: {
  page: number;
  total: number;
  go: (p: number) => void;
}) {
  return (
    <nav className="row justify-end my-6" aria-label="Pagination">
      <small>
        {page * pageSize + 1}–{Math.min(total, (page + 1) * pageSize)} of {total}
      </small>
      <Button
        disabled={!page}
        size="icon"
        variant="outline"
        aria-label="Previous page"
        onClick={() => go(page - 1)}
      >
        <ChevronLeft />
      </Button>
      <Button
        disabled={(page + 1) * pageSize >= total}
        size="icon"
        variant="outline"
        aria-label="Next page"
        onClick={() => go(page + 1)}
      >
        <ChevronRight />
      </Button>
    </nav>
  );
}
export function Archive({
  cfg,
  f,
  set,
  open,
}: {
  cfg: Config;
  f: Filters;
  set: (f: Filters) => void;
  open: (id: number, draft: boolean) => void;
}) {
  const [data, show] = useState<Results>();
  const patch = (v: Partial<Filters>) => set({ ...f, page: 0, ...v });
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(
      () =>
        api("list", f)
          .then((r) => {
            if (!alive) return;
            if (!r.rows.length && f.page)
              patch({ page: Math.max(0, Math.ceil(r.total / pageSize) - 1) });
            else show(r);
          })
          .catch(report),
      f.q ? 160 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [f, cfg]);
  const names = {
    archive: "Archive",
    work: "My work",
    draft: "Drafts",
    trash: "Trash",
  };
  return (
    <>
      <section className="banner">
        <div>
          <small className="tracking-widest">PERSONAL CLIPPINGS</small>
          <h1>{names[f.status]}</h1>
        </div>
        <img src="/files.svg" alt="" />
      </section>
      <Switch
        value={f.status}
        change={(s) => patch({ status: s as Status })}
        items={Object.fromEntries(
          [Box, BookOpen, FilePenLine, Trash2].map((Icon, i) => {
            const k = Object.keys(names)[i] as Status;
            return [
              k,
              <>
                <Icon />
                {names[k]} <small>{data?.counts[k] ?? 0}</small>
              </>,
            ];
          }),
        )}
      />
      <div className="filters">
        <label className="relative">
          <Search className="absolute left-3 top-3" />
          <Input
            type="search"
            className="pl-10 h-10"
            aria-label="Search"
            placeholder="Search titles and authors…"
            value={f.q}
            onChange={(e) => patch({ q: e.target.value })}
          />
        </label>
        <Pick
          name="Type"
          value={f.typeId}
          empty="All types"
          options={cfg.types}
          cfg={cfg}
          kind="types"
          change={(typeId) => patch({ typeId })}
        />
        <Pick
          name="Tag"
          value={f.topicId}
          empty="All tags"
          options={cfg.topics}
          cfg={cfg}
          kind="topics"
          change={(topicId) => patch({ topicId })}
        />
        <Pick
          name="Language"
          value={f.lang}
          empty="Languages"
          options={Object.keys(langs)}
          change={(lang) => patch({ lang })}
        />
        <Pick
          name="Sort"
          value={f.sort}
          options={["Added", "Published"]}
          change={(sort) => patch({ sort: sort as Filters["sort"] })}
        />
      </div>
      {data &&
        (!data.total ? (
          <div className="panel py-12 text-center">
            <h2>
              {f.q || f.lang || f.topicId || f.typeId
                ? "No matching clippings"
                : names[f.status] + " is empty"}
            </h2>
          </div>
        ) : (
          <>
            <div className="shadow-lg bg-card">
              <Table className="archive shadow-none">
                <Table.Header>
                  <Table.Row>
                    {[
                      "TYPE",
                      "TAG",
                      "TITLE",
                      "AUTHOR",
                      "PUBLISHED",
                      "ADDED",
                      "LANG",
                    ].map((k) => (
                      <Table.Head key={k}>{k}</Table.Head>
                    ))}
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {data.rows.map((a) => {
                    const fullTitle = title(a, cfg);
                    const author = a.work
                      ? a.posts?.[0]?.handle || "Me"
                      : a.author?.trim() || a.source || "—";
                    const topic = label(cfg, "topics", a.primaryId),
                      type = label(cfg, "types", a.typeId);
                    return (
                      <Table.Row
                        key={a.id}
                        className={a.pin ? "pinned" : ""}
                        onClick={() => open(a.id!, a.status === "draft")}
                      >
                        <Table.Cell>
                          <Tip text={type}>
                            <button aria-label={type} className="symbol">
                              {glyph(cfg, a.typeId)}
                            </button>
                          </Tip>
                        </Table.Cell>
                        <Table.Cell>
                          {topic && (
                            <Badge
                              size="sm"
                              variant="outline"
                              className="tag-chip"
                              title={topic}
                            >
                              <span className="truncate max-w-[6em]">
                                {topic}
                              </span>
                            </Badge>
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          <div
                            className={
                              a.status === "archive" || a.status === "work"
                                ? "archive-title"
                                : "wrapped-title"
                            }
                          >
                            {a.pin && (
                              <Pin
                                className="inline mr-1"
                                fill="currentColor"
                              />
                            )}
                            <a
                              title={fullTitle}
                              aria-label={fullTitle}
                              href={path(a)}
                              onClick={(e) => e.preventDefault()}
                              lang={langs[a.lang]}
                            >
                              {fullTitle}
                            </a>
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          <span className="archive-author" title={author}>
                            {author}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          {(a.work
                            ? a.posts
                                ?.map((post) => post.date)
                                .sort()
                                .at(-1)
                            : a.date) || "—"}
                        </Table.Cell>
                        <Table.Cell>
                          {a.created ? added.format(new Date(a.created)) : "—"}
                        </Table.Cell>
                        <Table.Cell>{a.lang}</Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table>
            </div>
            <Pagination
              page={f.page}
              total={data.total}
              go={(page) => {
                patch({ page });
                scrollTo(0, 0);
              }}
            />
          </>
        ))}
    </>
  );
}
