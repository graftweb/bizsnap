import { createContext, useContext } from "react";

/** The texts the components bring themselves; an app overrides them per component with its labels prop. */
export interface UiTexts {
  close: string;
  search: string;
  filters: string;
  clearAll: string;
  removeFilter: string;
  breadcrumb: string;
  noData: string;
  selectAll: string;
  selectRow: string;
  selected: (count: number) => string;
  range: (from: number, to: number, total: number) => string;
  previousPage: string;
  nextPage: string;
  sidebar: string;
  toggleSidebar: string;
}

const EN: UiTexts = {
  close: "Close",
  search: "Search",
  filters: "Filters",
  clearAll: "Clear all",
  removeFilter: "Remove filter",
  breadcrumb: "Breadcrumb",
  noData: "No data",
  selectAll: "Select all",
  selectRow: "Select row",
  selected: (n) => n + " selected",
  range: (from, to, total) => from + "–" + to + " of " + total,
  previousPage: "Previous page",
  nextPage: "Next page",
  sidebar: "Sidebar",
  toggleSidebar: "Toggle sidebar",
};

const ZH: UiTexts = {
  close: "关闭",
  search: "搜索",
  filters: "筛选",
  clearAll: "全部清除",
  removeFilter: "移除筛选条件",
  breadcrumb: "面包屑",
  noData: "暂无数据",
  selectAll: "全选",
  selectRow: "选择此行",
  selected: (n) => "已选 " + n + " 项",
  range: (from, to, total) => "第 " + from + "–" + to + " 条，共 " + total + " 条",
  previousPage: "上一页",
  nextPage: "下一页",
  sidebar: "侧边栏",
  toggleSidebar: "展开或收起侧边栏",
};

/** The texts for a locale: Chinese for zh-*, English otherwise. */
export function uiTexts(locale: string | undefined): UiTexts {
  return locale?.toLowerCase().startsWith("zh") ? ZH : EN;
}

/** The app's locale, set by BizSnapProvider from app.context.locale. */
export const LocaleContext = createContext<string | undefined>(undefined);

/** The components' texts in the app's locale; without BizSnapProvider, in the document's language. */
export function useUiTexts(): UiTexts {
  const locale = useContext(LocaleContext);
  return uiTexts(locale ?? (typeof document === "undefined" ? undefined : document.documentElement.lang));
}
