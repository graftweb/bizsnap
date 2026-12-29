import { Tooltip as T } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const TooltipProvider = T.Provider;

/** A tooltip on its child; none when label is empty. */
export function Tip({ label, side = "right", children, className }: { label?: string; side?: ComponentProps<typeof T.Content>["side"]; children: ReactNode; className?: string }) {
  if (!label) return <>{children}</>;
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className={cn("z-50 rounded-md bg-foreground px-2 py-1 text-xs text-background", className)}>
          {label}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
