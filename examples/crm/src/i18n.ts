import { useGraftContext } from "@graftweb/react/app";
import type { Tone } from "@bizsnap/ui/components";
import type { Stage } from "./api";

// Every text the user sees, per language. The Shell gives the user's language as app.context.locale.
const en = {
  deals: "Deals",
  dealsDescription: "Open and closed deals of all customers",
  customers: "Customers",
  customersDescription: "Companies you sell to",
  newDeal: "New deal",
  newCustomer: "New customer",
  search: "Search",
  stage: "Stage",
  allStages: "All stages",
  title: "Title",
  customer: "Customer",
  amount: "Amount",
  owner: "Owner",
  ownerHint: "Leave empty to own it yourself.",
  findPeople: "Search people",
  peopleFailed: "Could not search people. Check your connection and try again.",
  peopleDenied: "This app may not look up people: you have not allowed it.",
  me: "Me",
  city: "City",
  openAmount: "Open amount",
  updated: "Updated",
  noDeals: "No deals",
  noDealsHint: "Deals you create appear here.",
  noCustomers: "No customers",
  move: "Move",
  moved: "Deal moved",
  stale: "Someone changed this deal meanwhile: it was reloaded",
  created: "Created",
  notFound: "Not found",
  back: "Back",
  basics: "Basics",
  save: "Save",
  cancel: "Cancel",
  loadFailed: "Could not load",
  retry: "Retry",
  error: "Something went wrong",
  pipelineOpen: "open",
  stages: { lead: "Lead", qualified: "Qualified", proposal: "Proposal", won: "Won", lost: "Lost" } as Record<Stage, string>,
};

export type Messages = typeof en;

const zhCN: Messages = {
  deals: "商机",
  dealsDescription: "所有客户的商机",
  customers: "客户",
  customersDescription: "你的客户公司",
  newDeal: "新建商机",
  newCustomer: "新建客户",
  search: "搜索",
  stage: "阶段",
  allStages: "全部阶段",
  title: "标题",
  customer: "客户",
  amount: "金额",
  owner: "负责人",
  ownerHint: "留空则由你负责。",
  findPeople: "搜索成员",
  peopleFailed: "无法搜索成员，请检查网络后重试。",
  peopleDenied: "你尚未允许此应用查找成员。",
  me: "我",
  city: "城市",
  openAmount: "进行中金额",
  updated: "更新时间",
  noDeals: "暂无商机",
  noDealsHint: "新建的商机会显示在这里。",
  noCustomers: "暂无客户",
  move: "推进",
  moved: "商机阶段已更新",
  stale: "这个商机刚被其他人修改，已重新加载",
  created: "已创建",
  notFound: "找不到",
  back: "返回",
  basics: "基本信息",
  save: "保存",
  cancel: "取消",
  loadFailed: "加载失败",
  retry: "重试",
  error: "出错了",
  pipelineOpen: "进行中",
  stages: { lead: "线索", qualified: "已确认", proposal: "方案", won: "赢单", lost: "输单" },
};

export const STAGE_TONE: Record<Stage, Tone> = { lead: "neutral", qualified: "info", proposal: "warning", won: "success", lost: "destructive" };

export function useT(): Messages & { locale: string; money: (n: number) => string; date: (iso: string) => string } {
  const { locale = "en", timeZone } = useGraftContext();
  const m: Messages = locale.startsWith("zh") ? zhCN : en;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "CNY", maximumFractionDigits: 0 });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", ...(timeZone ? { timeZone } : {}) });
  return { ...m, locale, money: (n) => money.format(n), date: (iso) => date.format(new Date(iso)) };
}
