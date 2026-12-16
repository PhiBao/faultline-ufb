"use client";

// Console strip: last lines of sandbox output, sunken bg, mono, expandable.

import { useState } from "react";
import type { LogLine } from "@/lib/types";

export function ConsoleStrip({ logs }: { logs: LogLine[] }) {
  const [open, setOpen] = useState(false);
  const visible = open ? logs : logs.slice(-6);

  return (
    <div className="hairline-t bg-bg-sunken">
      <div className="flex items-center justify-between px-4 py-1.5">
        <span className="label-mono !text-[10px] !text-text-faint">console</span>
        <button
          onClick={() => setOpen((v) => !v)}
          className="label-mono !text-[10px] !text-text-faint hover:!text-fault cursor-pointer"
        >
          {open ? "collapse" : `expand (${logs.length})`}
        </button>
      </div>
      <div
        className={`px-4 pb-3 overflow-y-auto num text-[11px] leading-relaxed ${
          open ? "max-h-64" : "max-h-36"
        }`}
      >
        {visible.length === 0 && <div className="text-text-faint">waiting for the machine…</div>}
        {visible.map((l, i) => (
          <div key={i} className="flex gap-2">
            <span className="text-text-faint shrink-0">
              {new Date(l.ts).toLocaleTimeString("en-GB", { hour12: false })}
            </span>
            <span
              className={
                l.level === "error"
                  ? "text-break"
                  : l.level === "warn"
                    ? "text-fault"
                    : "text-text-dim"
              }
            >
              {l.text}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
