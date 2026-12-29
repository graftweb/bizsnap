import { Button, Input } from "@bizsnap/ui/components";
import { Tip } from "../components/tip";
import { PinIcon, PinOffIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { IndexedShortcut } from "../catalog";
import { AppIcon } from "../layout/AppIcon";
import { Page } from "../layout/AppLayout";
import { TABLET, useMediaQuery } from "../lib/media";
import { useShell } from "../shell/context";

/** Every shortcut of every package, by package, with a search and a pin to the sidebar. */
export function AppsPage() {
  const { t, text, index, prefs, updatePrefs } = useShell();
  const [q, setQ] = useState("");
  // Not on phones: focusing the field would open the keyboard on every visit.
  const tablet = useMediaQuery(TABLET);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out: { id: string; name: string; iconUrl?: string | undefined; items: IndexedShortcut[] }[] = [];
    for (const pkg of index.packages.values()) {
      const name = text(pkg.name);
      const items = index.shortcuts.filter(
        (s) => s.package === pkg.id && (!needle || name.toLowerCase().includes(needle) || text(s.title).toLowerCase().includes(needle) || text(s.group).toLowerCase().includes(needle)),
      );
      if (items.length) out.push({ id: pkg.id, name, iconUrl: pkg.iconUrl, items });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }, [index, q, text]);
  const pinned = new Set(prefs.pinned);
  const toggle = (key: string) =>
    updatePrefs((p) => ({ ...p, pinned: p.pinned.includes(key) ? p.pinned.filter((k) => k !== key) : [...p.pinned, key] }));

  return (
    <Page title={t("apps.title")}>
      <div className="relative mb-6 max-w-md">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus={tablet} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("apps.search")} className="pl-9" aria-label={t("apps.search")} />
      </div>
      {groups.length === 0 && <p className="text-sm text-muted-foreground">{t("apps.empty")}</p>}
      <div className="space-y-8">
        {groups.map((g) => (
          <section key={g.id} aria-label={g.name}>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <AppIcon src={g.iconUrl} name={g.name} />
              {g.name}
            </h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((s) => {
                const name = text(s.title);
                const isPinned = pinned.has(s.key);
                return (
                  <li key={s.key} className="group flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-accent/50">
                    <AppIcon src={s.iconUrl ?? g.iconUrl} name={name} className="size-9 text-sm" />
                    <Link to={s.path} className="min-w-0 flex-1 after:absolute" data-testid={"shortcut-" + s.key}>
                      <div className="truncate text-sm font-medium">{name}</div>
                      {s.group && <div className="truncate text-xs text-muted-foreground">{text(s.group)}</div>}
                    </Link>
                    <Tip label={isPinned ? t("apps.unpin") : t("apps.pin")} side="left">
                      <Button variant="ghost" size="icon" aria-label={isPinned ? t("apps.unpin") : t("apps.pin")} aria-pressed={isPinned} onClick={() => toggle(s.key)} data-testid={"pin-" + s.key}>
                        {isPinned ? <PinOffIcon /> : <PinIcon />}
                      </Button>
                    </Tip>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}
