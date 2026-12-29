import { useEffect, useState } from "react";
import { useGraftContext, useRemote } from "@graftweb/react/app";
import { Nav, Widget, type WidgetParams } from "@bizsnap/sdk";
import { EmptyState } from "@bizsnap/ui/components";
import { CheckCheckIcon } from "lucide-react";

interface Item {
  id: string;
  title: string;
  path: string;
}

// Sample data; a real widget asks its backend (rootstock.fetch) or another app's exported methods.
const ITEMS: Item[] = [
  { id: "1", title: "SO-1004 · Acme", path: "/orders/4" },
  { id: "2", title: "SO-1008 · Bolt Logistics", path: "/orders/8" },
  { id: "3", title: "PO-2203 · Cobalt Foods", path: "/purchasing/3" },
];

const TEXT = {
  en: { pending: "pending", empty: "Nothing to approve", open: "Open" },
  "zh-CN": { pending: "项待审批", empty: "没有待审批的单据", open: "打开" },
};

// No router: a widget, a side panel or a one-screen tool. The Shell draws the widget's frame (title, menu, drag
// handle); the app draws only the body, and adapts to the size it gets with container queries.
export function App() {
  const ctx = useGraftContext();
  const t = (ctx.locale ?? "en").startsWith("zh") ? TEXT["zh-CN"] : TEXT.en;
  const params = ctx.params as Partial<WidgetParams>;
  const widget = useRemote("host", Widget);
  const nav = useRemote("host", Nav);
  const [items] = useState(ITEMS);

  // The count on the widget's frame, which the Shell draws.
  useEffect(() => {
    void widget.setBadge(items.length ? String(items.length) : null).catch(() => {});
  }, [widget, items.length]);

  if (items.length === 0) return <EmptyState size="compact" icon={<CheckCheckIcon />} title={t.empty} className="h-full" />;

  const rows = params.size?.rows ?? 3;
  return (
    <div className="@container flex h-full flex-col gap-3 p-4">
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular">{items.length}</span>
        <span className="text-sm text-muted-foreground">{t.pending}</span>
      </div>
      {/* Only as many lines as the widget's height holds; a taller widget shows more. */}
      <ul className="hidden min-h-0 flex-col gap-1 overflow-y-auto @[16rem]:flex">
        {items.slice(0, Math.max(1, rows * 2 - 3)).map((i) => (
          <li key={i.id}>
            <button
              type="button"
              onClick={() => void nav.open({ path: i.path })}
              className="w-full truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
            >
              {i.title}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
