import * as React from "react";
import { cn } from "../lib/cn.js";

export interface EmptyStateProps extends Omit<React.ComponentProps<"div">, "title"> {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Usually one button that resolves the emptiness ("New order"). */
  action?: React.ReactNode;
  /** "compact" for widgets and table bodies. */
  size?: "default" | "compact";
}

/** What a page, table or widget shows when there is nothing yet, or an error. */
export function EmptyState({ icon, title, description, action, size = "default", className, ...props }: EmptyStateProps) {
  const compact = size === "compact";
  return (
    <div
      data-slot="empty-state"
      className={cn("flex flex-col items-center justify-center text-center", compact ? "gap-1.5 p-4" : "gap-3 px-6 py-12", className)}
      {...props}
    >
      {icon && <div className={cn("text-muted-foreground", compact ? "[&_svg]:size-6" : "[&_svg]:size-12")}>{icon}</div>}
      <div className={cn("font-semibold", compact ? "text-sm" : "text-lg")}>{title}</div>
      {description && <p className={cn("max-w-prose text-muted-foreground", compact ? "text-xs" : "text-sm")}>{description}</p>}
      {action && <div className={compact ? "mt-1" : "mt-2"}>{action}</div>}
    </div>
  );
}
