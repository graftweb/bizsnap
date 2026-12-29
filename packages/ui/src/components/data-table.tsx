import * as React from "react";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "../lib/cn.js";
import { useUiTexts } from "../lib/texts.js";
import { Button } from "./ui/button.js";
import { Checkbox } from "./ui/checkbox.js";
import { Skeleton } from "./ui/skeleton.js";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table.js";
import { EmptyState } from "./empty-state.js";

export type SortValue = string | number | Date | null | undefined;

export interface DataColumn<T> {
  id: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  /** Makes the column sortable on the client, by this value. */
  sortValue?: (row: T) => SortValue;
  /** Makes the column sortable when the caller sorts (onSortChange with manual sorting). */
  sortable?: boolean;
  /** Numbers, amounts, quantities: tabular figures, aligned to the end. */
  numeric?: boolean;
  align?: "start" | "center" | "end";
  /** A CSS width, such as "8rem". */
  width?: string;
  /** Hide the column where the table is narrower than this container size. */
  hideBelow?: "md" | "lg" | "xl";
}

export interface Sort {
  id: string;
  desc: boolean;
}

export interface Paging {
  /** Zero-based. */
  page: number;
  pageSize: number;
  /** Rows in all pages; with it, paging is the caller's (rows is the current page). Without it, rows are paged here. */
  total?: number;
  onPageChange: (page: number) => void;
}

export interface DataTableLabels {
  empty?: React.ReactNode;
  selectAll?: string;
  selectRow?: string;
  selected?: (count: number) => React.ReactNode;
  range?: (from: number, to: number, total: number) => React.ReactNode;
  previous?: string;
  next?: string;
}

export interface DataTableProps<T> {
  columns: DataColumn<T>[];
  rows: T[];
  rowId: (row: T) => string;
  /** Controlled sort; without onSortChange the table sorts itself, by the columns' sortValue. */
  sort?: Sort | null;
  onSortChange?: (sort: Sort | null) => void;
  /** With onSortChange: the caller sorts rows (on the server); the table only shows the state. */
  manualSorting?: boolean;
  paging?: Paging;
  loading?: boolean;
  /** Shown instead of the rows, such as an EmptyState with a retry button. */
  error?: React.ReactNode;
  /** Shown when there are no rows. */
  empty?: React.ReactNode;
  onRowClick?: (row: T) => void;
  /** Row selection, by row id. */
  selected?: string[];
  onSelectedChange?: (ids: string[]) => void;
  /** The actions for the selected rows, in a bar under the table. */
  bulkActions?: (ids: string[]) => React.ReactNode;
  /** How a row looks where the table is narrow (below 42rem): a card instead of a table row. */
  mobileCard?: (row: T) => React.ReactNode;
  labels?: DataTableLabels;
  className?: string;
}

const HIDE: Record<NonNullable<DataColumn<unknown>["hideBelow"]>, string> = {
  md: "hidden @3xl:table-cell",
  lg: "hidden @5xl:table-cell",
  xl: "hidden @7xl:table-cell",
};

function compare(a: SortValue, b: SortValue): number {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

function alignOf(c: DataColumn<unknown>): string {
  const a = c.align ?? (c.numeric ? "end" : "start");
  return a === "end" ? "text-right" : a === "center" ? "text-center" : "text-left";
}

/**
 * A data table: sorting, paging, row selection with bulk actions, loading, empty and error states, and cards
 * instead of rows where it is narrow. Its breakpoints are container queries: it adapts to its own width.
 */
export function DataTable<T>(props: DataTableProps<T>) {
  const { columns, rows, rowId, paging, loading, error, empty, onRowClick, selected, onSelectedChange, bulkActions, mobileCard, className } = props;
  const texts = useUiTexts();
  const l: Required<DataTableLabels> = {
    empty: texts.noData,
    selectAll: texts.selectAll,
    selectRow: texts.selectRow,
    selected: texts.selected,
    range: texts.range,
    previous: texts.previousPage,
    next: texts.nextPage,
    ...props.labels,
  };

  const [ownSort, setOwnSort] = React.useState<Sort | null>(null);
  const sort = props.onSortChange ? (props.sort ?? null) : ownSort;
  const setSort = props.onSortChange ?? setOwnSort;

  const sorted = React.useMemo(() => {
    if (!sort || (props.onSortChange && props.manualSorting)) return rows;
    const col = columns.find((c) => c.id === sort.id);
    if (!col?.sortValue) return rows;
    const value = col.sortValue;
    const out = [...rows].sort((a, b) => compare(value(a), value(b)));
    return sort.desc ? out.reverse() : out;
  }, [rows, columns, sort, props.onSortChange, props.manualSorting]);

  const local = paging && paging.total === undefined;
  const total = paging ? (paging.total ?? sorted.length) : sorted.length;
  const shown = local ? sorted.slice(paging.page * paging.pageSize, (paging.page + 1) * paging.pageSize) : sorted;
  const pageCount = paging ? Math.max(1, Math.ceil(total / paging.pageSize)) : 1;

  const selectable = !!onSelectedChange;
  const chosen = new Set(selected ?? []);
  const shownIds = shown.map(rowId);
  const allChosen = shownIds.length > 0 && shownIds.every((id) => chosen.has(id));
  const someChosen = shownIds.some((id) => chosen.has(id));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    onSelectedChange?.([...next]);
  };
  const toggleAll = (on: boolean) => {
    const next = new Set(chosen);
    for (const id of shownIds) on ? next.add(id) : next.delete(id);
    onSelectedChange?.([...next]);
  };

  const cycleSort = (c: DataColumn<T>) => {
    if (!sort || sort.id !== c.id) setSort({ id: c.id, desc: false });
    else if (!sort.desc) setSort({ id: c.id, desc: true });
    else setSort(null);
  };

  const state = loading ? "loading" : error ? "error" : shown.length === 0 ? "empty" : "rows";
  const span = columns.length + (selectable ? 1 : 0);
  const message = state === "error" ? error : state === "empty" ? (empty ?? <EmptyState size="compact" title={l.empty} />) : null;

  return (
    <div data-slot="data-table" data-state={state} className={cn("@container flex flex-col gap-2", className)}>
      <div className={cn("overflow-hidden rounded-lg border bg-card", mobileCard && "hidden @2xl:block")}>
        <Table>
          <TableHeader className="bg-muted/60">
            <TableRow className="hover:bg-transparent">
              {selectable && (
                <TableHead className="w-10">
                  <Checkbox aria-label={l.selectAll} checked={allChosen ? true : someChosen ? "indeterminate" : false} onCheckedChange={(v) => toggleAll(v === true)} />
                </TableHead>
              )}
              {columns.map((c) => {
                const canSort = !!c.sortValue || !!c.sortable;
                const dir = sort?.id === c.id ? (sort.desc ? "descending" : "ascending") : undefined;
                const Icon = dir === "ascending" ? ArrowUpIcon : dir === "descending" ? ArrowDownIcon : ArrowUpDownIcon;
                return (
                  <TableHead
                    key={c.id}
                    aria-sort={canSort ? (dir ?? "none") : undefined}
                    style={c.width ? { width: c.width } : undefined}
                    className={cn("text-xs font-medium text-muted-foreground", alignOf(c as DataColumn<unknown>), c.hideBelow && HIDE[c.hideBelow])}
                  >
                    {canSort ? (
                      <button
                        type="button"
                        onClick={() => cycleSort(c)}
                        className={cn("-mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-foreground", (c.align ?? (c.numeric ? "end" : "start")) === "end" && "flex-row-reverse")}
                      >
                        {c.header}
                        <Icon aria-hidden className={cn("size-3.5", !dir && "opacity-40")} />
                      </button>
                    ) : (
                      c.header
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {state === "loading" &&
              Array.from({ length: Math.min(paging?.pageSize ?? 5, 8) }, (_, i) => (
                <TableRow key={i} className="h-(--bs-row-height)">
                  {Array.from({ length: span }, (_, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-full max-w-40" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            {message && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={span}>{message}</TableCell>
              </TableRow>
            )}
            {state === "rows" &&
              shown.map((row) => {
                const id = rowId(row);
                return (
                  <TableRow
                    key={id}
                    data-state={chosen.has(id) ? "selected" : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn("h-(--bs-row-height) text-dense", onRowClick && "cursor-pointer")}
                  >
                    {selectable && (
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox aria-label={l.selectRow} checked={chosen.has(id)} onCheckedChange={(v) => toggle(id, v === true)} />
                      </TableCell>
                    )}
                    {columns.map((c) => (
                      <TableCell key={c.id} className={cn(alignOf(c as DataColumn<unknown>), c.numeric && "tabular", c.hideBelow && HIDE[c.hideBelow])}>
                        {c.cell(row)}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>
      </div>

      {mobileCard && (
        <ul className="flex flex-col gap-2 @2xl:hidden">
          {state === "loading" &&
            Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="rounded-lg border bg-card p-4">
                <Skeleton className="mb-2 h-4 w-1/2" />
                <Skeleton className="h-3 w-3/4" />
              </li>
            ))}
          {message && <li className="rounded-lg border bg-card">{message}</li>}
          {state === "rows" &&
            shown.map((row) => {
              const id = rowId(row);
              return (
                <li
                  key={id}
                  data-state={chosen.has(id) ? "selected" : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn("flex items-start gap-3 rounded-lg border bg-card p-4 data-[state=selected]:bg-accent", onRowClick && "cursor-pointer")}
                >
                  {selectable && (
                    <span onClick={(e) => e.stopPropagation()} className="flex min-h-11 min-w-11 -m-3 items-center justify-center">
                      <Checkbox aria-label={l.selectRow} checked={chosen.has(id)} onCheckedChange={(v) => toggle(id, v === true)} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">{mobileCard(row)}</div>
                </li>
              );
            })}
        </ul>
      )}

      {selectable && chosen.size > 0 && bulkActions && (
        <div role="region" aria-label={String(l.selected(chosen.size))} className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-popover p-2 pl-3 text-popover-foreground shadow-md">
          <span className="text-sm font-medium tabular">{l.selected(chosen.size)}</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">{bulkActions([...chosen])}</div>
        </div>
      )}

      {paging && total > 0 && (
        <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <span className="tabular">{l.range(paging.page * paging.pageSize + 1, Math.min((paging.page + 1) * paging.pageSize, total), total)}</span>
          <Button variant="outline" size="icon-sm" aria-label={l.previous} disabled={paging.page <= 0} onClick={() => paging.onPageChange(paging.page - 1)}>
            <ChevronLeftIcon aria-hidden />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label={l.next} disabled={paging.page >= pageCount - 1} onClick={() => paging.onPageChange(paging.page + 1)}>
            <ChevronRightIcon aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
