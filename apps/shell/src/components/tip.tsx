import { Tooltip, TooltipContent, TooltipTrigger } from "@bizsnap/ui/components";
import type { ComponentProps, ReactNode } from "react";

/** A tooltip on its child; none when label is empty. */
export function Tip({ label, side = "right", children }: { label?: string | undefined; side?: ComponentProps<typeof TooltipContent>["side"]; children: ReactNode }) {
  if (!label) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
