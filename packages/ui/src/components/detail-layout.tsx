import * as React from "react";
import { cn } from "../lib/cn.js";

export interface DetailLayoutProps extends React.ComponentProps<"div"> {
  /** The side column: properties, relations, activity. Below the main column where the page is narrow. */
  aside?: React.ReactNode;
}

/** A detail page's body: the main column and a 20rem side column where the page is wide enough. */
export function DetailLayout({ aside, className, children, ...props }: DetailLayoutProps) {
  return (
    <div data-slot="detail-layout" className={cn("@container", className)} {...props}>
      <div className="grid gap-(--bs-section-gap) @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-(--bs-section-gap)">{children}</div>
        {aside && <aside className="flex min-w-0 flex-col gap-(--bs-section-gap)">{aside}</aside>}
      </div>
    </div>
  );
}
