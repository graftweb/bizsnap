import * as React from "react";
import { cn } from "../lib/cn.js";

export interface FormSectionProps extends Omit<React.ComponentProps<"section">, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
}

/**
 * A group of form fields with a title and a description: side by side where the form is wide enough (a container
 * query, so it works in narrow frames and dialogs), stacked otherwise.
 */
export function FormSection({ title, description, className, children, ...props }: FormSectionProps) {
  return (
    <section data-slot="form-section" className={cn("@container", className)} {...props}>
      <div className="grid gap-4 @2xl:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] @2xl:gap-8">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        <div className="flex max-w-(--bs-form-max-width) flex-col gap-(--bs-field-gap)">{children}</div>
      </div>
    </section>
  );
}
