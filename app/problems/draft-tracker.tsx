import type { Step } from "@/lib/idea-draft";

// A delivery-style progress bar: each step lights up as the email moves along.
export function DraftTracker({ steps }: { steps: Step[] }) {
  const doneCount = steps.filter((s) => s.state === "done").length;
  const pct = Math.round((Math.max(0, doneCount - 1) / (steps.length - 1)) * 100);
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <div className="relative">
        <div className="absolute left-[8.33%] right-[8.33%] top-4 h-1.5 rounded-full bg-slate-200" />
        <div className="absolute left-[8.33%] top-4 h-1.5 rounded-full bg-emerald-500 transition-all" style={{ width: `${(pct * 83.34) / 100}%` }} />
        <ol className="relative grid grid-cols-6 gap-1">
          {steps.map((s, i) => (
            <li key={s.label} className="flex flex-col items-center text-center">
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ring-4 ring-white ${
                  s.state === "done"
                    ? "bg-emerald-500 text-white"
                    : s.state === "current"
                      ? "bg-indigo-600 text-white"
                      : s.state === "problem"
                        ? "bg-amber-500 text-white"
                        : "bg-slate-200 text-slate-500"
                }`}
              >
                {s.state === "done" ? "✓" : s.state === "problem" ? "!" : i + 1}
              </span>
              <span className={`mt-2 text-xs font-bold leading-tight sm:text-sm ${s.state === "todo" ? "text-slate-400" : "text-slate-900"}`}>{s.label}</span>
              {s.detail && <span className="text-xs text-slate-500">{s.detail}</span>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
