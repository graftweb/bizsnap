import * as React from "react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "../lib/cn.js";
import { useUiTexts } from "../lib/texts.js";

export interface Crumb {
  label: React.ReactNode;
  /** Where the crumb leads; the last crumb (the current page) usually has none. */
  href?: string;
}

export interface PageHeaderProps extends Omit<React.ComponentProps<"header">, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** The app's own levels above this page; the Shell shows its own levels itself. */
  breadcrumbs?: Crumb[];
  /** Draws a crumb's link, for a router's Link: (crumb, children) => <Link to={crumb.href}>{children}</Link>. */
  renderLink?: (crumb: Crumb & { href: string }, children: React.ReactNode) => React.ReactNode;
  /** Next to the title, such as a StatusBadge on a detail page. */
  status?: React.ReactNode;
  /** Buttons at the end: at most one primary action. */
  actions?: React.ReactNode;
  /**
   * The document title, which the Shell shows as the browser's and the phone's title bar. Defaults to the title
   * when it is a string; false leaves the document title alone.
   */
  documentTitle?: string | false;
}

/** The header every page starts with: breadcrumbs, title, status, description and actions. */
export function PageHeader({ title, description, breadcrumbs, renderLink, status, actions, documentTitle, className, ...props }: PageHeaderProps) {
  const texts = useUiTexts();
  const docTitle = documentTitle === false ? undefined : (documentTitle ?? (typeof title === "string" ? title : undefined));
  React.useEffect(() => {
    if (docTitle) document.title = docTitle;
  }, [docTitle]);

  return (
    <header data-slot="page-header" className={cn("flex flex-col gap-2", className)} {...props}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label={texts.breadcrumb}>
          <ol className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {breadcrumbs.map((c, i) => (
              <li key={i} className="flex items-center gap-1">
                {i > 0 && <ChevronRightIcon aria-hidden className="size-3" />}
                {c.href ? (
                  renderLink ? (
                    renderLink(c as Crumb & { href: string }, c.label)
                  ) : (
                    <a href={c.href} className="hover:text-foreground">
                      {c.label}
                    </a>
                  )
                ) : (
                  <span aria-current={i === breadcrumbs.length - 1 ? "page" : undefined}>{c.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-xl font-semibold tracking-tight">{title}</h1>
            {status}
          </div>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
