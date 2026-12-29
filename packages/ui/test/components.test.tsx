import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DataTable, EmptyState, FilterBar, LocaleContext, PageHeader, StatCard, StatusBadge, cn, type DataColumn } from "@bizsnap/ui/components";

interface Order {
  id: string;
  customer: string;
  total: number;
}

const rows: Order[] = [
  { id: "1", customer: "Acme", total: 120 },
  { id: "2", customer: "Bolt", total: 80 },
  { id: "3", customer: "Core", total: 300 },
];

const columns: DataColumn<Order>[] = [
  { id: "customer", header: "Customer", cell: (o) => o.customer, sortValue: (o) => o.customer },
  { id: "total", header: "Total", cell: (o) => o.total.toFixed(2), sortValue: (o) => o.total, numeric: true, hideBelow: "md" },
];

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("cn", () => {
  it("knows text-dense is a font size", () => {
    expect(cn("text-sm", "text-dense")).toBe("text-dense");
    expect(cn("text-dense text-foreground")).toBe("text-dense text-foreground");
  });
});

describe("built-in texts", () => {
  const zh = (el: React.ReactElement) => html(<LocaleContext.Provider value="zh-CN">{el}</LocaleContext.Provider>);
  it("follow the app's locale", () => {
    expect(zh(<FilterBar onSearchChange={() => {}} filters={<span />} />)).toContain("筛选");
    expect(zh(<DataTable columns={columns} rows={[]} rowId={(o) => o.id} />)).toContain("暂无数据");
    expect(html(<LocaleContext.Provider value="en"><FilterBar onSearchChange={() => {}} filters={<span />} /></LocaleContext.Provider>)).toContain("Filters");
  });
  it("give way to the labels an app passes", () => {
    expect(zh(<FilterBar onSearchChange={() => {}} filters={<span />} labels={{ filters: "条件" }} />)).toContain("条件");
  });
});

describe("StatusBadge", () => {
  it("shows the text with the tone's subtle background and dot", () => {
    const out = html(<StatusBadge tone="success">Paid</StatusBadge>);
    expect(out).toContain('data-tone="success"');
    expect(out).toContain("bg-bs-success-subtle");
    expect(out).toContain("bg-bs-success");
    expect(out).toContain("text-foreground");
    expect(out).toContain("Paid");
    expect(html(<StatusBadge dot={false}>Draft</StatusBadge>)).not.toContain("rounded-full");
  });
});

describe("PageHeader", () => {
  it("renders breadcrumbs, title, status and actions", () => {
    const out = html(
      <PageHeader
        title="Order 42"
        description="Placed today"
        breadcrumbs={[{ label: "Orders", href: "/orders" }, { label: "Order 42" }]}
        status={<StatusBadge tone="info">Open</StatusBadge>}
        actions={<button>Approve</button>}
      />,
    );
    expect(out).toContain("<h1");
    expect(out).toContain('href="/orders"');
    expect(out).toContain('aria-current="page"');
    expect(out).toContain("Placed today");
    expect(out).toContain("Approve");
  });

  it("draws crumb links with the given renderer", () => {
    const out = html(<PageHeader title="X" breadcrumbs={[{ label: "Home", href: "/" }]} renderLink={(c, children) => <i data-to={c.href}>{children}</i>} />);
    expect(out).toContain('<i data-to="/">Home</i>');
  });
});

describe("StatCard", () => {
  it("colours a good trend as success and a bad one as destructive", () => {
    expect(html(<StatCard label="Revenue" value="¥1,200" delta={{ value: "+5%", trend: "up" }} />)).toContain("text-bs-success");
    expect(html(<StatCard label="Churn" value="3%" delta={{ value: "+1%", trend: "up", good: "down" }} />)).toContain("text-destructive");
  });
});

describe("EmptyState", () => {
  it("renders title, description and action", () => {
    const out = html(<EmptyState title="No orders" description="Create one" action={<button>New</button>} />);
    expect(out).toContain("No orders");
    expect(out).toContain("Create one");
    expect(out).toContain("New");
  });
});

describe("DataTable", () => {
  const order = (out: string) => ["Acme", "Bolt", "Core"].sort((a, b) => out.indexOf(a) - out.indexOf(b));

  it("renders rows, sorted when a sort is given", () => {
    const out = html(<DataTable columns={columns} rows={rows} rowId={(o) => o.id} sort={{ id: "total", desc: true }} onSortChange={() => {}} />);
    expect(order(out)).toEqual(["Core", "Acme", "Bolt"]);
    expect(out).toContain('aria-sort="descending"');
    expect(out).toContain("tabular");
    expect(out).toContain("hidden @3xl:table-cell");
  });

  it("leaves rows as given with manual sorting", () => {
    const out = html(<DataTable columns={columns} rows={rows} rowId={(o) => o.id} sort={{ id: "total", desc: true }} onSortChange={() => {}} manualSorting />);
    expect(order(out)).toEqual(["Acme", "Bolt", "Core"]);
  });

  it("pages rows locally and shows the range", () => {
    const out = html(<DataTable columns={columns} rows={rows} rowId={(o) => o.id} paging={{ page: 1, pageSize: 2, onPageChange: () => {} }} />);
    expect(out).toContain("Core");
    expect(out).not.toContain("Acme");
    expect(out).toContain("3–3 of 3");
  });

  it("shows the empty, loading and error states", () => {
    expect(html(<DataTable columns={columns} rows={[]} rowId={(o) => o.id} />)).toContain("No data");
    expect(html(<DataTable columns={columns} rows={rows} rowId={(o) => o.id} loading />)).toContain('data-state="loading"');
    expect(html(<DataTable columns={columns} rows={rows} rowId={(o) => o.id} error={<p>Failed</p>} />)).toContain("Failed");
  });

  it("renders cards for narrow containers when mobileCard is given", () => {
    const out = html(<DataTable columns={columns} rows={rows} rowId={(o) => o.id} mobileCard={(o) => <b>{o.customer}</b>} />);
    expect(out).toContain("hidden @2xl:block");
    expect(out).toContain("<b>Acme</b>");
  });

  it("shows the bulk actions for selected rows", () => {
    const out = html(
      <DataTable columns={columns} rows={rows} rowId={(o) => o.id} selected={["2"]} onSelectedChange={() => {}} bulkActions={(ids) => <button>{`Delete ${ids.length}`}</button>} />,
    );
    expect(out).toContain("1 selected");
    expect(out).toContain("Delete 1");
  });
});
