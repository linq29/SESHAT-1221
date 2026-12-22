import { useId, useState } from "react";
import { media, upload, type ConfigChange } from "./api";
import { report } from "./components/WarningDismiss";
import type { Account, Article, Config, Publication } from "./model";
import { Select } from "@/components/retroui/Select";
import { Input, Button, Pick, useDialog } from "./ui";
import { DatePicker } from "./editor/DatePicker";

// Simple Icons 13.21.0 (CC0), bundled for offline use.
const platformIcons = new Map([
  ["ao3", "archiveofourown"],
  ["bilibili", "bilibili"],
  ["weibo", "sinaweibo"],
  ["mastodon", "mastodon"],
  ["monado", "mastodon"],
  ["moda.do", "mastodon"],
]);

export function PlatformIcon({ cfg, source }: { cfg: Config; source: string }) {
  const icon = cfg.platformIcons?.[source];
  const builtin = platformIcons.get(source.trim().toLowerCase());
  const src = icon
    ? media(icon)
    : builtin
      ? "/platforms/" + builtin + ".svg"
      : "";
  return src ? (
    <img className="size-5 shrink-0 object-contain" alt="" src={src} />
  ) : null;
}

function AccountLabel({
  cfg,
  source,
  handle,
}: {
  cfg: Config;
  source: string;
  handle?: string;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-[0.5em]">
      <PlatformIcon cfg={cfg} source={source} />
      <span className="truncate">
        {[handle, source].filter(Boolean).join(" · ") || "Choose account"}
      </span>
    </span>
  );
}

export function Suggestions({
  cfg,
  label,
  value,
  change,
}: {
  cfg: Config;
  label: string;
  value: string;
  change: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, select] = useState(-1);
  const list = useId();
  const matches = cfg.sources.filter((name) =>
    name.toLowerCase().includes(value.toLowerCase()),
  );
  function choose(index: number) {
    const item = matches[index];
    if (!item) return;
    change(item);
    setOpen(false);
  }
  return (
    <div className="relative grid gap-1">
      <label>
        {label}
        <Input
          role="combobox"
          aria-expanded={open}
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={
            open && active >= 0 ? list + "-" + active : undefined
          }
          value={value}
          onFocus={() => {
            select(-1);
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            change(e.target.value);
            setOpen(true);
            select(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (e.key === "Enter" && open && active >= 0) {
              e.preventDefault();
              choose(active);
            }
            if (matches.length && ["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              setOpen(true);
              const index =
                e.key === "ArrowDown"
                  ? (active + 1) % matches.length
                  : active <= 0
                    ? matches.length - 1
                    : active - 1;
              select(index);
              document
                .getElementById(list + "-" + index)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
      </label>
      {open && !!matches.length && (
        <div
          role="listbox"
          id={list}
          className="absolute top-full z-10 w-full max-h-48 overflow-auto border-2 bg-white"
        >
          {matches.map((name, i) => {
            const start = name.toLowerCase().indexOf(value.toLowerCase());
            return (
              <button
                type="button"
                id={list + "-" + i}
                tabIndex={-1}
                role="option"
                key={i}
                aria-selected={i === active}
                className="flex w-full items-center gap-2 text-left p-2 hover:bg-primary aria-selected:bg-primary"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
              >
                <span>
                  {name.slice(0, start)}
                  <strong>{name.slice(start, start + value.length)}</strong>
                  {name.slice(start + value.length)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Publications({
  a,
  tr,
  cfg,
  change,
}: {
  a: Article;
  tr: boolean;
  cfg: Config;
  change: (p: Partial<Article>) => void;
}) {
  const key = tr ? "translatedPosts" : "posts";
  const status = tr ? "translatedPostStatus" : "postStatus";
  const posts = a[key] ?? [];
  const set = (rows: Publication[]) => change({ [key]: rows });
  return (
    <>
      <label>
        Publish Status
        <Pick
          name="Publish Status"
          options={["Unpublished", "Published", "No plans to publish"]}
          empty="Choose status"
          value={a[status] ?? ""}
          change={(value) => change({ [status]: value })}
        />
      </label>
      {posts.map((p, i) => {
        const update = (patch: Partial<Publication>) =>
          set(posts.map((row, j) => (i === j ? { ...row, ...patch } : row)));
        return (
          <div
            key={i}
            className="grid grid-cols-1 min-w-0 gap-3 border-t-2 pt-3"
          >
            <label>
              Publishing account
              <Select
                value={p.accountId ?? ""}
                onValueChange={(id) => {
                  const account = cfg.accounts?.find((item) => item.id === id);
                  if (account)
                    update({
                      source: account.source,
                      handle: account.handle,
                      accountId: account.id,
                      url: undefined,
                    });
                }}
              >
                <Select.Trigger
                  aria-label="Publishing account"
                  className="w-full min-w-0"
                >
                  <AccountLabel cfg={cfg} source={p.source} handle={p.handle} />
                </Select.Trigger>
                <Select.Content alignItemWithTrigger={false}>
                  {cfg.accounts
                    ?.filter((account) => !account.retired)
                    .map((account) => (
                      <Select.Item
                        key={account.id}
                        value={account.id}
                        label={account.handle + " · " + account.source}
                      >
                        <AccountLabel
                          cfg={cfg}
                          source={account.source}
                          handle={account.handle}
                        />
                      </Select.Item>
                    ))}
                </Select.Content>
              </Select>
            </label>
            <label>
              Post ID
              <Input
                value={p.postId}
                onChange={(e) => update({ postId: e.target.value })}
              />
            </label>
            <DatePicker value={p.date} change={(date) => update({ date })} />
            <Button
              variant="outline"
              onClick={() => set(posts.filter((_, j) => j !== i))}
            >
              Remove publication
            </Button>
          </div>
        );
      })}
      <Button
        variant="outline"
        disabled={!cfg.accounts?.some((account) => !account.retired)}
        onClick={() => set([...posts, { source: "", postId: "", date: "" }])}
      >
        Add publication
      </Button>
      {!cfg.accounts?.some((account) => !account.retired) && (
        <small>Add a publishing account in Settings → Accounts.</small>
      )}
    </>
  );
}

export function Accounts({
  cfg,
  save,
}: {
  cfg: Config;
  save: (p: ConfigChange) => Promise<void>;
}) {
  const [edit, set] = useState<Partial<Account>>({});
  const { ask, dialog } = useDialog();
  const platform = edit.source;
  const setPlatform = (source: string) =>
    set((current) => ({ ...current, source }));
  return (
    <div className="grid gap-3">
      <div className="grid gap-2">
        <label className="grid gap-1">
          Platform
          <Pick
            name="Platform"
            value={platform ?? ""}
            empty="Choose platform"
            options={cfg.platforms}
            change={setPlatform}
          />
        </label>
        <div className="row">
          <Button
            variant="outline"
            onClick={() =>
              ask({
                title: "Add platform",
                initial: "",
                action: "Add",
                submit: async (name) => {
                  await save({ old: "", new: name });
                  setPlatform(name);
                },
              })
            }
          >
            Add platform
          </Button>
          {platform && (
            <>
              <Button
                variant="ghost"
                onClick={() =>
                  ask({
                    title: "Rename " + platform,
                    initial: platform,
                    action: "Rename",
                    submit: async (name) => {
                      if (!name) throw Error("Enter a name.");
                      if (name !== platform)
                        await save({ old: platform, new: name });
                      setPlatform(name);
                    },
                  })
                }
              >
                Rename platform
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  ask({
                    title: "Remove " + platform + "?",
                    action: "Remove",
                    submit: async () => {
                      await save({ old: platform, new: "" });
                      setPlatform("");
                    },
                  })
                }
              >
                Remove platform
              </Button>
            </>
          )}
        </div>
      </div>
      {platform && (
        <div className="grid gap-2">
          <label className="grid gap-1">
            Icons
            <span className="row">
              <PlatformIcon cfg={cfg} source={platform} />
              <Input
                type="file"
                accept="image/*"
                aria-label="Icons"
                className="min-w-0 flex-1"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file)
                    upload(file)
                      .then((icon) => save({ platform, icon }))
                      .catch(report);
                  event.target.value = "";
                }}
              />
            </span>
          </label>
          {cfg.platformIcons?.[platform] && (
            <Button
              variant="ghost"
              onClick={() => save({ platform, icon: "" }).catch(report)}
            >
              Clear icon
            </Button>
          )}
        </div>
      )}
      <Input
        placeholder="Handle"
        aria-label="Handle"
        value={edit.handle ?? ""}
        onChange={(e) => set({ ...edit, handle: e.target.value })}
      />
      <label>
        Publication URL prefix
        <Input
          value={edit.prefix ?? ""}
          onChange={(e) => set({ ...edit, prefix: e.target.value })}
        />
      </label>
      <Button
        disabled={!edit.source || !edit.handle?.trim()}
        onClick={() => {
          const { source, handle } = edit;
          if (!source || !handle?.trim()) return;
          return save({
            platform: source,
            accountId: edit.id,
            prefix: edit.prefix ?? "",
            handle,
            retired: edit.retired,
          })
            .then(() => set({}))
            .catch(report);
        }}
      >
        {edit.id ? "Save account" : "Add account"}
      </Button>
      {edit.id && (
        <Button variant="outline" onClick={() => set({})}>
          Cancel
        </Button>
      )}
      {(cfg.accounts ?? []).map((account) => (
        <div key={account.id} className="row">
          <div className="grow min-w-0">
            <AccountLabel
              cfg={cfg}
              source={account.source}
              handle={account.handle}
            />
          </div>
          <Button variant="outline" onClick={() => set(account)}>
            Edit
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              save({
                platform: account.source,
                accountId: account.id,
                prefix: account.prefix ?? "",
                handle: account.handle,
                retired: !account.retired,
              })
                .then(() => set({}))
                .catch(report)
            }
          >
            {account.retired ? "Reactivate" : "Retire"}
          </Button>
        </div>
      ))}
      {dialog}
    </div>
  );
}
