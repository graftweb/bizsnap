import * as React from "react";
import { cn } from "../lib/cn.js";

/** The content area of a page: the page padding and maximum width of the design tokens. */
export function Page({ className, wide = false, ...props }: React.ComponentProps<"main"> & { wide?: boolean }) {
  return (
    <main
      data-slot="page"
      className={cn("mx-auto flex w-full flex-col gap-(--bs-section-gap) p-(--bs-page-padding)", wide ? "max-w-none" : "max-w-(--bs-page-max-width)", className)}
      {...props}
    />
  );
}
