import * as React from "react";
import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";
import { cn } from "../lib/cn.js";

export interface StatDelta {
  /** As shown, such as "+12.5%" or "−3". */
  value: string;
  trend: "up" | "down" | "flat";
  /** Which direction is good news (default "up"): it is shown in the success colour, the other in the destructive one. */
  good?: "up" | "down";
  /** What it compares with, such as "vs last month". */
  label?: React.ReactNode;
}

export interface StatCardProps extends Omit<React.ComponentProps<"div">, "children"> {
  label: React.ReactNode;
  value: React.ReactNode;
  delta?: StatDelta;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
}

/** One key figure: label, value in large tabular figures, and how it changed. */
export function StatCard({ label, value, delta, hint, icon, className, ...props }: StatCardProps) {
  const good = delta && delta.trend !== "flat" && delta.trend === (delta.good ?? "up");
  const Arrow = delta?.trend === "up" ? ArrowUpRightIcon : delta?.trend === "down" ? ArrowDownRightIcon : ArrowRightIcon;
  return (
    <div data-slot="stat-card" className={cn("flex flex-col gap-2 rounded-lg border bg-card p-(--bs-card-padding) text-card-foreground", className)} {...props}>
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{label}</span>
        {icon && <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>}
      </div>
      <div className="text-3xl font-semibold tracking-tight tabular">{value}</div>
      {(delta || hint) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {delta && (
            <span
              data-trend={delta.trend}
              className={cn("inline-flex items-center gap-0.5 font-medium tabular", delta.trend === "flat" ? "text-muted-foreground" : good ? "text-bs-success" : "text-destructive")}
            >
              <Arrow aria-hidden className="size-3.5" />
              {delta.value}
            </span>
          )}
          {delta?.label && <span>{delta.label}</span>}
          {hint && <span>{hint}</span>}
        </div>
      )}
    </div>
  );
}
