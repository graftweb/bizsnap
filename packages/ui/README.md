# @bizsnap/ui

Design tokens, themes and (soon) components of BizSnap, shared by the Shell and Mini Apps, so every app looks like one product in light and dark mode.

## Tokens

\`\`\`css
/* src/index.css of an app or the Shell */
@import "tailwindcss";
@import "@bizsnap/ui/theme.css";
@import "@bizsnap/ui/mono.css"; /* optional: Geist Mono for --font-mono */
\`\`\`

\`theme.css\` defines the tokens of the design handbook (light on \`:root\`, dark on \`.dark\`), maps them to Tailwind v4 utilities with \`@theme inline\`, bundles the Geist font (Graft's CSP only allows fonts of the app's own origin) and sets the base styles. Token names follow shadcn/ui (\`--background\`, \`--primary\`, \`--muted-foreground\` …), so generated components use them as they are; BizSnap's own tokens start with \`--bs-\`:

| Utilities | Tokens |
|---|---|
| \`bg-background\` \`text-foreground\` \`bg-card\` \`bg-popover\` \`bg-muted\` \`text-muted-foreground\` \`bg-bs-surface-sunken\` \`text-bs-foreground-subtle\` | surfaces and text |
| \`bg-primary\` \`bg-secondary\` \`bg-accent\` \`ring-ring\` \`border-border\` \`border-input\` \`border-bs-border-strong\` \`bg-bs-overlay\` | interaction |
| \`bg-bs-success\` \`text-bs-success-foreground\` \`bg-bs-success-subtle\`, the same for \`warning\`, \`info\`, \`neutral\`; \`bg-destructive\` \`bg-bs-destructive-subtle\` | status |
| \`bg-chart-1\` … \`bg-chart-8\` | chart series, in order |
| \`bg-sidebar\` \`text-sidebar-foreground\` … | the Shell's sidebar |
| \`text-xs\` 12/16 · \`text-sm\` 13/20 · **\`text-base\` 14/22** · \`text-md\` 16/24 · \`text-lg\` … \`text-3xl\` | type scale |
| \`rounded-sm\` \`rounded-md\` \`rounded-lg\` \`rounded-xl\` (from \`--radius\`, 8px) · \`shadow-xs\` … \`shadow-lg\` · \`tabular\` | shape, elevation, tabular numbers |
| \`var(--bs-page-padding)\` \`var(--bs-control-height)\` \`var(--bs-row-height)\` \`var(--bs-card-padding)\` \`var(--bs-field-gap)\` | layout and density |

Use the tokens only: no Tailwind palette classes (\`bg-white\`, \`text-gray-500\`) and no colour literals in apps, or they will not follow the theme. A test checks the WCAG contrast of every text/background pair in both modes.

## Themes

The Shell decides the mode (resolving the user's "system" preference) and the few tokens it overrides, and sends them to apps as Graft's \`context.theme\`:

\`\`\`ts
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
\`\`\`

In an app, \`BizSnapProvider\` applies the theme before the first paint of the app's content and follows every change:

\`\`\`tsx
import { GraftProvider } from "@graftweb/react/app";
import { BizSnapProvider } from "@bizsnap/ui/react";

createRoot(root).render(
  <GraftProvider options={{ fallback: "standalone" }} fallback={null}>
    <BizSnapProvider>
      <App />
    </BizSnapProvider>
  </GraftProvider>,
);
\`\`\`

Without React, \`syncTheme(app)\` does the same with an app of \`@graftweb/app\`. Outside a host (\`fallback: "standalone"\`) the system preference decides.

Only these tokens can be overridden at run time, and only with values that pass a check (colours, lengths, the density keyword, a font scale between 0.85 and 1.25): \`--primary\`, \`--primary-foreground\`, \`--ring\`, \`--accent\`, \`--accent-foreground\`, \`--radius\`, \`--bs-density\` (\`comfortable\` or \`compact\`; it sets \`data-density\` on \`<html>\`) and \`--bs-font-scale\`. Every other value comes from the \`theme.css\` the app was built with, so a new Shell never changes how an older app looks.

| Export | |
|---|---|
| \`applyTheme(theme, root?)\` | sets the \`dark\` class, \`color-scheme\`, \`data-density\` and the overridable tokens; returns the mode |
| \`syncTheme(app, root?)\` | \`applyTheme\` now and on every \`app.onContext\`; returns the unsubscribe function |
| \`sanitizeTokens(tokens)\` | the overridable tokens with valid values |
| \`resolveMode(preference, systemDark)\`, \`systemPrefersDark()\` | \`"light" \\| "dark" \\| "system"\` to a mode |
| \`brandTokens({ chroma, hue }, mode)\` | the interaction tokens for a brand colour, at a lightness that keeps text on it readable |
| \`OVERRIDABLE_TOKENS\`, \`TOKENS_VERSION\` | |
| \`BizSnapProvider\`, \`useThemeMode()\` (\`@bizsnap/ui/react\`) | the React binding |

To avoid a light flash while an app loads, the Shell also gives the app's frame its colour scheme (\`.dark [data-graft-app] iframe { color-scheme: dark }\`), and an app's \`index.html\` says \`<meta name="color-scheme" content="light dark">\`.
