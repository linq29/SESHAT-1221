import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "@/components/retroui/Popover";
import { Button, Input } from "../ui";

const monthName = new Intl.DateTimeFormat("en", {
  month: "long",
  year: "numeric",
});
const dateName = new Intl.DateTimeFormat("en", { dateStyle: "full" });

function calendarDay(year: number, month: number, day: number) {
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(year, month, day);
  return date;
}

function isoDate(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, "0"))
    .join("-");
}

export function DatePicker({
  value,
  change,
}: {
  value: string;
  change: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => new Date());
  const [entry, setEntry] = useState(value);
  const [error, setError] = useState(false);
  const year = month.getFullYear();
  const index = month.getMonth();
  const firstDay = calendarDay(year, index, 1).getDay();
  const days = calendarDay(year, index + 1, 0).getDate();

  function choose(date: string) {
    change(date);
    setOpen(false);
  }

  return (
    <div className="date-picker grid gap-1.5">
      <span className="font-semibold">Publish date</span>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) {
            const date = new Date(`${value}T12:00:00`);
            setMonth(Number.isNaN(date.getTime()) ? new Date() : date);
            setEntry(value);
            setError(false);
          }
          setOpen(next);
        }}
      >
        <Popover.Trigger
          render={
            <Button
              variant="outline"
              className="date-control justify-between"
            />
          }
          aria-label="Publish date"
        >
          {value || "Choose a date"}
          <CalendarDays />
        </Popover.Trigger>
        <Popover.Content
          className="date-picker"
          aria-label="Choose publish date"
        >
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const normalized = entry.replace(
                /^(\d{4})(\d{2})(\d{2})$/,
                "$1-$2-$3",
              );
              const date = new Date(`${normalized}T12:00:00`);
              if (
                /^\d{4}-\d{2}-\d{2}$/.test(normalized) &&
                !Number.isNaN(date.getTime()) &&
                date.getFullYear() > 0 &&
                isoDate(date) === normalized
              )
                choose(normalized);
              else setError(true);
            }}
          >
            <Input
              className="date-control min-w-0"
              aria-label="Date (YYYY-MM-DD or YYYYMMDD)"
              placeholder="YYYY-MM-DD"
              value={entry}
              onChange={(event) => {
                setEntry(event.target.value);
                setError(false);
              }}
            />
            <Button className="date-control" variant="ghost" type="submit">
              Apply
            </Button>
          </form>
          {error && (
            <p role="alert" className="mt-2">
              Enter a valid date in YYYY-MM-DD or YYYYMMDD format.
            </p>
          )}
          <div className="row my-3 justify-between">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous month"
              disabled={year === 1 && index === 0}
              onClick={() => setMonth(calendarDay(year, index - 1, 1))}
            >
              <ChevronLeft />
            </Button>
            <span aria-live="polite">{monthName.format(month)}</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next month"
              disabled={year === 9999 && index === 11}
              onClick={() => setMonth(calendarDay(year, index + 1, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
          <div
            className="grid grid-cols-7 text-center"
            aria-label="Days of the month"
          >
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
              <span key={day}>{day}</span>
            ))}
            {Array.from({ length: firstDay }, (_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const date = calendarDay(year, index, i + 1);
              const iso = isoDate(date);
              return (
                <Button
                  key={iso}
                  variant="ghost"
                  className={`date-control p-1 ${iso === value ? "bg-primary" : ""}`}
                  aria-label={dateName.format(date)}
                  aria-pressed={iso === value}
                  onClick={() => choose(iso)}
                >
                  {i + 1}
                </Button>
              );
            })}
          </div>
          {value && (
            <Button
              variant="ghost"
              className="date-control mt-2"
              onClick={() => choose("")}
            >
              Clear date
            </Button>
          )}
        </Popover.Content>
      </Popover>
    </div>
  );
}
