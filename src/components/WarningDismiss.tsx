import { useEffect, useEffectEvent } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./retroui/Button";

const duration = 10_000;

export function WarningDismiss({ close }: { close: () => void }) {
  const expire = useEffectEvent(close);
  useEffect(() => {
    const timer = window.setTimeout(() => expire(), duration);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <span className="inline-flex shrink-0 items-center gap-2">
      <svg
        className="size-5 -rotate-90"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          opacity=".25"
        />
        <circle
          className="warning-countdown"
          cx="12"
          cy="12"
          r="9"
          fill="none"
          strokeWidth="3"
          pathLength="1"
          style={{ animationDuration: `${duration}ms` }}
        />
      </svg>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="p-1"
        aria-label="Close warning"
        onClick={close}
      >
        <X className="size-5" aria-hidden="true" />
      </Button>
    </span>
  );
}

export function report(error: unknown) {
  const id = toast.error(
    <div className="flex items-center justify-between gap-3">
      <span>{String(error)}</span>
      <WarningDismiss close={() => toast.dismiss(id)} />
    </div>,
    { duration: Infinity },
  );
}
