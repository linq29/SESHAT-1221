import { useState } from "react";
import { GripVertical, Pencil, Trash2, Plus, Lock } from "lucide-react";
import { Accounts } from "./Publishing";
import { api, type ConfigChange } from "./api";
import { report } from "./components/WarningDismiss";
import { glyph, type Kind, type Config } from "./model";
import { Modal, Switch, Button, Input, Tip, useDialog } from "./ui";
export function Settings({
  cfg,
  update,
  close,
}: {
  cfg: Config;
  update: (c: Config) => void;
  close: () => void;
}) {
  const [tab, select] = useState<Exclude<Kind, "platforms"> | "accounts">(
      "types",
    ),
    [name, setName] = useState("");
  const { ask, dialog } = useDialog();
  const kind = tab === "accounts" ? "platforms" : tab;
  const items = cfg[kind],
    first = kind === "types" ? 1 : 0;
  async function configure(data: ConfigChange) {
    update(await api("config", { kind, ...data }));
  }
  async function move(i: number, j: number) {
    if (i === j || Math.min(i, j) < first || Math.max(i, j) >= items.length)
      return;
    const order = [...items];
    order.splice(j, 0, ...order.splice(i, 1));
    await configure({ order });
  }
  return (
    <Modal title="Settings" close={close}>
      <div className="grid gap-4 min-w-0">
        <Switch
          value={tab}
          items={{
            types: "TYPE",
            topics: "TAG",
            sources: "SOURCE",
            accounts: "ACCOUNTS",
          }}
          change={(k) => {
            select(k as Exclude<Kind, "platforms"> | "accounts");
            setName("");
          }}
        />
        {tab === "accounts" ? (
          <Accounts cfg={cfg} save={configure} />
        ) : (
          <>
            <form
              className="flex gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                configure({ old: "", new: name })
                  .then(() => setName(""))
                  .catch(report);
              }}
            >
              <Input
                value={name}
                aria-label="Name"
                placeholder={
                  kind === "topics" ? "New tag" : "New " + kind.slice(0, -1)
                }
                onChange={(e) => setName(e.target.value)}
              />
              <Button type="submit" disabled={!name.trim()}>
                <Plus />
                Add
              </Button>
            </form>
            <div className="max-h-[48vh] overflow-y-auto">
              {items.map((n, i) => (
                <div
                  key={n}
                  className="flex items-center min-h-14 border-b gap-3"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const j = e.dataTransfer.getData(
                      "application/x-seshat-1221",
                    );
                    if (j) move(+j, i).catch(report);
                  }}
                >
                  {i < first ? (
                    <Lock size={20} />
                  ) : (
                    <button
                      aria-label={"Move " + n}
                      draggable
                      className="cursor-grab"
                      onDragStart={(e) =>
                        e.dataTransfer.setData(
                          "application/x-seshat-1221",
                          String(i),
                        )
                      }
                      onKeyDown={(e) => {
                        if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                          e.preventDefault();
                          move(i, i + (e.key === "ArrowUp" ? -1 : 1)).catch(
                            report,
                          );
                        }
                      }}
                    >
                      <GripVertical />
                    </button>
                  )}
                  {kind === "types" && (
                    <span className="symbol">
                      {glyph(cfg, cfg.categoryIds.types[n])}
                    </span>
                  )}
                  <span className="flex-1 wrap-anywhere">{n}</span>
                  {i >= first && (
                    <>
                      <Tip text="Rename">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={"Rename " + n}
                          onClick={() =>
                            ask({
                              title: "Rename " + n,
                              initial: n,
                              action: "Rename",
                              submit: (s) => {
                                if (!s) throw Error("Enter a name.");
                                return configure({ old: n, new: s });
                              },
                            })
                          }
                        >
                          <Pencil />
                        </Button>
                      </Tip>
                      <Tip text="Remove">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={"Remove " + n}
                          onClick={() =>
                            ask({
                              title: "Remove " + n + "?",
                              action: "Remove",
                              submit: () => configure({ old: n, new: "" }),
                            })
                          }
                        >
                          <Trash2 />
                        </Button>
                      </Tip>
                    </>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {dialog}
    </Modal>
  );
}
