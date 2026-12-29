# @bizsnap/ui

Design tokens, themes and components of BizSnap, shared by the Shell and Mini Apps, so every app looks like one product in light and dark mode.

## Tokens

```css
/* src/index.css of an app or the Shell */
@import "tailwindcss";
@import "@bizsnap/ui/theme.css";
@import "@bizsnap/ui/mono.css"; /* optional: Geist Mono for --font-mono */
```

`theme.css` defines the tokens of the design handbook (light on `:root`, dark on `.dark`), maps them to Tailwind v4 utilities with `@theme inline`, bundles the Geist font (Graft's CSP only allows fonts of the app's own origin) and sets the base styles. Token names follow shadcn/ui (`--background`, `--primary`, `--muted-foreground` …), so generated components use them as they are; BizSnap's own tokens start with `--bs-`:

| Utilities | Tokens |
|---|---|
| `bg-background` `text-foreground` `bg-card` `bg-popover` `bg-muted` `text-muted-foreground` `bg-bs-surface-sunken` `text-bs-foreground-subtle` | surfaces and text |
| `bg-primary` `bg-secondary` `bg-accent` `ring-ring` `border-border` `border-input` `border-bs-border-strong` `bg-bs-overlay` | interaction |
| `bg-bs-success` `text-bs-success-foreground` `bg-bs-success-subtle`, the same for `warning`, `info`, `neutral`; `bg-destructive` `bg-bs-destructive-subtle` | status |
| `bg-chart-1` … `bg-chart-8` | chart series, in order |
| `bg-sidebar` `text-sidebar-foreground` … | the Shell's sidebar |
| Tailwind's scale: `text-xs` 12 · **`text-sm` 14 (body text)** · `text-base` 16 (inputs on phones) · `text-lg` … `text-3xl`; plus `text-dense` 13 for tables | type scale |
| `rounded-sm` `rounded-md` `rounded-lg` `rounded-xl` (from `--radius`, 8px) · `shadow-xs` … `shadow-lg` · `tabular` | shape, elevation, tabular numbers |
| `var(--bs-page-padding)` `var(--bs-control-height)` `var(--bs-row-height)` `var(--bs-card-padding)` `var(--bs-field-gap)` | layout and density |

Use the tokens only: no Tailwind palette classes (`bg-white`, `text-gray-500`) and no colour literals in apps, or they will not follow the theme. A test checks the WCAG contrast of every text/background pair in both modes.

## Themes

The Shell decides the mode (resolving the user's "system" preference) and the few tokens it overrides, and sends them to apps as Graft's `context.theme`:

```ts
import { applyTheme, brandTokens, resolveMode, systemPrefersDark } from "@bizsnap/ui";

const theme = () => {
  const mode = resolveMode(prefs.theme, systemPrefersDark());
  return { mode, tokens: { ...brandTokens(tenant.brand, mode), "--bs-density": prefs.density } };
};
const host = await createHost({ name: "BizSnap", theme: theme() });
applyTheme(theme()); // the Shell's own document
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  applyTheme(theme());
  host.setContext({ theme: theme() });
});
```

In an app, `BizSnapProvider` applies the theme before the first paint of the app's content and follows every change:

```tsx
import { GraftProvider } from "@graftweb/react/app";
import { BizSnapProvider } from "@bizsnap/ui/react";

createRoot(root).render(
  <GraftProvider options={{ fallback: "standalone" }} fallback={null}>
    <BizSnapProvider>
      <App />
    </BizSnapProvider>
  </GraftProvider>,
);
```

Without React, `syncTheme(app)` does the same with an app of `@graftweb/app`. Outside a host (`fallback: "standalone"`) the system preference decides.

Only these tokens can be overridden at run time, and only with values that pass a check (colours, lengths, the density keyword, a font scale between 0.85 and 1.25): `--primary`, `--primary-foreground`, `--ring`, `--accent`, `--accent-foreground`, `--radius`, `--bs-density` (`comfortable` or `compact`; it sets `data-density` on `<html>`) and `--bs-font-scale`. Every other value comes from the `theme.css` the app was built with, so a new Shell never changes how an older app looks.

| Export | |
|---|---|
| `applyTheme(theme, root?)` | sets the `dark` class, `color-scheme`, `data-density` and the overridable tokens; returns the mode |
| `syncTheme(app, root?)` | `applyTheme` now and on every `app.onContext`; returns the unsubscribe function |
| `sanitizeTokens(tokens)` | the overridable tokens with valid values |
| `resolveMode(preference, systemDark)`, `systemPrefersDark()` | `"light" \\| "dark" \\| "system"` to a mode |
| `brandTokens({ chroma, hue }, mode)` | the interaction tokens for a brand colour, at a lightness that keeps text on it readable |
| `OVERRIDABLE_TOKENS`, `TOKENS_VERSION` | |
| `BizSnapProvider`, `useThemeMode()` (`@bizsnap/ui/react`) | the React binding |

To avoid a light flash while an app loads, the Shell also gives the app's frame its colour scheme (`.dark [data-graft-app] iframe { color-scheme: dark }`), and an app's `index.html` says `<meta name="color-scheme" content="light dark">`.

## Components

```tsx
import { Page, PageHeader, FilterBar, DataTable, StatusBadge, Button } from "@bizsnap/ui/components";

<Page>
  <PageHeader title="Orders" description="All open orders" actions={<Button>New order</Button>} />
  <FilterBar search={q} onSearchChange={setQ} filters={<StatusSelect />} active={chips} onRemove={removeChip} />
  <DataTable
    columns={[
      { id: "no", header: "No.", cell: (o) => o.no, sortValue: (o) => o.no },
      { id: "status", header: "Status", cell: (o) => <StatusBadge tone={tone(o.status)}>{o.statusLabel}</StatusBadge> },
      { id: "total", header: "Total", cell: (o) => money(o.total), sortValue: (o) => o.total, numeric: true },
    ]}
    rows={orders}
    rowId={(o) => o.id}
    paging={{ page, pageSize: 20, total, onPageChange: setPage }}
    onRowClick={(o) => navigate(o.id)}
    mobileCard={(o) => <OrderCard order={o} />}
  />
</Page>
```

| Component | |
|---|---|
| `Page` | the content area: page padding, maximum width, gaps between sections |
| `PageHeader` | breadcrumbs (the app's own levels), title, status, description, actions; sets `document.title`, which the Shell shows |
| `FilterBar` | debounced search, filter controls (inline where there is room, in a sheet on narrow screens), removable chips |
| `DataTable` | columns with sorting (client or server), paging (client or server), row selection with a bulk action bar, loading / empty / error states, columns hidden below a width, cards instead of rows below 42rem |
| `StatusBadge` | a status in one of the tones `neutral`, `info`, `success`, `warning`, `destructive`: the colour repeats what the text says |
| `StatCard` | a key figure with its trend (`good: "down"` for figures that should fall) |
| `EmptyState` | nothing yet, no results, or an error; `size="compact"` in widgets and tables |
| `FormSection` | a titled group of fields, side by side where the form is wide enough |
| `DetailLayout` | a detail page's main column and a side column |
| primitives | shadcn/ui's `Button`, `Badge`, `Card`, `Checkbox`, `Dialog`, `DropdownMenu`, `Input`, `Label`, `Select`, `Separator`, `Sheet`, `Skeleton`, `Table`, `Tabs`, `Textarea`, `Tooltip` (radix-nova style; controls follow the density tokens); the `Sidebar` from `@bizsnap/ui/sidebar` |

Breakpoints inside the components are container queries, so they adapt to the width they get: a page, a dialog or a dashboard widget. Texts the components draw themselves (`"No data"`, `"Filters"` …) are English by default; pass `labels` to translate them.

The Shell draws toasts (`bizsnap.ui.toast` of `@bizsnap/sdk`), so there is no toast component here.

### As source: the shadcn registry

`npm run build` also writes a [shadcn registry](https://ui.shadcn.com/docs/registry) of the same components to `dist/registry`, with imports rewritten to a shadcn project's aliases, for an app that wants to change a component's source:

```jsonc
// components.json
"registries": { "@bizsnap": "https://cdn.jsdelivr.net/npm/@bizsnap/ui@0/dist/registry/{name}.json" }
```

```sh
npx shadcn add @bizsnap/data-table   # with its dependencies: @bizsnap/button, @bizsnap/table … and @bizsnap/utils (cn)
```

The registry's `utils` item replaces `lib/utils.ts` with a `cn` that knows BizSnap's utilities. The app still imports `@bizsnap/ui/theme.css` for the tokens.
