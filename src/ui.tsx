import { useState, type ReactNode, type ReactElement } from "react";
import { Select } from "@/components/retroui/Select";
import { Dialog } from "@/components/retroui/Dialog";
import { Input } from "@/components/retroui/Input";
import { Button } from "@/components/retroui/Button";
import { Tooltip } from "@/components/retroui/Tooltip";
import { Tabs } from "@/components/retroui/Tab";
import { WarningDismiss } from "@/components/WarningDismiss";
import { type Config, glyph } from "./model";
export { Input, Button };
export { Badge } from "@/components/retroui/Badge";
export function Tip({
  text,
  children,
}: {
  text: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <Tooltip.Trigger render={children} />
      <Tooltip.Content className="max-w-xs break-words">{text}</Tooltip.Content>
    </Tooltip>
  );
}
export function Pick({
  name,
  value,
  options,
  change,
  empty,
  cfg,
  kind,
}: {
  name: string;
  value: string;
  options: string[];
  change: (s: string) => void;
  empty?: string;
  cfg?: Config;
  kind?: "types" | "topics";
}) {
  const id = (s: string) => (s && kind && cfg ? cfg.categoryIds[kind][s] : s);
  const desc = (s: string) =>
    s && kind === "types" && cfg ? (
      <>
        <span className="symbol">{glyph(cfg, id(s))}</span> {s}
      </>
    ) : (
      s || empty
    );
  return (
    <Select value={value} onValueChange={(v) => v !== null && change(v)}>
      <Select.Trigger aria-label={name} className="min-w-0 w-full px-3">
        <span className="truncate">
          {desc(options.find((s) => id(s) === value) ?? "")}
        </span>
      </Select.Trigger>
      <Select.Content
        alignItemWithTrigger={false}
        className="w-max max-w-[85vw] min-w-(--anchor-width)"
      >
        {(empty ? ["", ...options] : options).map((s) => (
          <Select.Item key={s} value={id(s)} label={s || empty}>
            {desc(s)}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
}
export function Switch({
  items,
  value,
  change,
}: {
  items: Record<string, ReactNode>;
  value: string;
  change: (s: string) => void;
}) {
  return (
    <Tabs value={value} onValueChange={(v) => change(String(v))}>
      <Tabs.List className="flex-wrap space-x-0 gap-1">
        {Object.entries(items).map(([k, v]) => (
          <Tabs.Trigger
            key={k}
            value={k}
            className="gap-2 cursor-pointer hover:border-black max-[560px]:px-2"
          >
            {v}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs>
  );
}
export function Modal({
  title,
  children,
  close,
  alert,
  timedWarning,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  alert?: boolean;
  timedWarning?: boolean;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Content
        role={alert || timedWarning ? "alertdialog" : "dialog"}
        aria-label={title}
        className="app-dialog w-[92vw] max-w-xl max-h-[90vh] overflow-y-auto"
      >
        <Dialog.Header className="gap-4 px-5 py-3" asChild={timedWarning}>
          <h2 className="font-bold text-xl">{title}</h2>
          {timedWarning && <WarningDismiss close={close} />}
        </Dialog.Header>
        <div className="grid min-w-0 gap-5 p-5">{children}</div>
      </Dialog.Content>
    </Dialog>
  );
}
type Question = {
  onCancel?: () => void;
  cancel?: string;
  title: string;
  action: string;
  initial?: string;
  submit: (s: string) => unknown;
};
export function useDialog() {
  const [question, ask] = useState<Question>();
  const [busy, set] = useState(false),
    [error, fail] = useState("");
  function close() {
    if (!busy) {
      ask(undefined);
      fail("");
    }
  }
  const dialog = question && (
    <Modal
      title={question.title}
      alert={question.initial === undefined}
      close={() => {
        if (!busy) question.onCancel?.();
        close();
      }}
    >
      <form
        className="grid gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const s = String(
            new FormData(e.currentTarget).get("value") ?? "",
          ).trim();
          set(true);
          try {
            await question.submit(s);
            close();
          } catch (err) {
            fail(String(err));
          } finally {
            set(false);
          }
        }}
      >
        {question.initial !== undefined && (
          <div>
            <Input
              autoFocus
              aria-label={question.title}
              name="value"
              defaultValue={question.initial}
            />
          </div>
        )}
        {error && (
          <p className="p-3" role="alert">
            {error}
          </p>
        )}
        <Dialog.Footer
          position="static"
          className="flex-wrap border-0 min-h-0 p-0 gap-3"
        >
          <Button
            variant="outline"
            onClick={() => {
              if (!busy) question.onCancel?.();
              close();
            }}
            type="button"
          >
            {question.cancel ?? "Cancel"}
          </Button>
          <Button disabled={busy} type="submit">
            {question.action}
          </Button>
        </Dialog.Footer>
      </form>
    </Modal>
  );
  return { ask, dialog };
}
