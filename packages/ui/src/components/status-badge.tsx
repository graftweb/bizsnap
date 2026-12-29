import * as React from "react";
import { cn } from "../lib/cn.js";

export type Tone = "neutral" | "info" | "success" | "warning" | "destructive";

const SUBTLE: Record<Tone, string> = {
  neutral: "bg-bs-neutral-subtle",
  info: "bg-bs-info-subtle",
  success: "bg-bs-success-subtle",
  warning: "bg-bs-warning-subtle",
  destructive: "bg-bs-destructive-subtle",
};

const DOT: Record<Tone, string> = {
  neutral: "bg-bs-neutral",
  info: "bg-bs-info",
  success: "bg-bs-success",
  warning: "bg-bs-warning",
  destructive: "bg-destructive",
};

export interface StatusBadgeProps extends React.ComponentProps<"span"> {
  tone?: Tone;
  /** Show the coloured dot (default true). The text says the status; the colour only repeats it. */
  dot?: boolean;
}

/** A status label: a subtle background of the tone, a dot of its colour and the text in the foreground colour. */
export function StatusBadge({ tone = "neutral", dot = true, className, children, ...props }: StatusBadgeProps) {
  return (
    <span
      data-slot="status-badge"
      data-tone={tone}
      className={cn("inline-flex h-5 shrink-0 items-center gap-1.5 rounded-sm px-1.5 text-xs font-medium whitespace-nowrap text-foreground", SUBTLE[tone], className)}
      {...props}
    >
      {dot && <span aria-hidden className={cn("size-1.5 rounded-full", DOT[tone])} />}
      {children}
    </span>
  );
}
