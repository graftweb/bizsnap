import { useGraftContext } from "@graftweb/react/app";

const en = {
  report: "Sales report",
  reportDescription: "Won and lost deals from the CRM",
  wonAmount: "Won",
  winRate: "Win rate",
  wonDeals: "Won deals",
  openDeals: "Open deals",
  byCustomer: "By customer",
  byOwner: "By owner",
  customer: "Customer",
  owner: "Owner",
  won: "Won",
  lost: "Lost",
  open: "Open",
  openInCrm: "Open in the CRM",
  loadFailed: "Could not load",
  crmUnavailable: "The CRM cannot give its deals right now. Try again later, or ask your administrator.",
  tryAgain: "Try again later.",
  errorCode: "Error code",
  retry: "Retry",
  error: "Something went wrong",
  empty: "No deals yet",
  company: "Whole company",
  companyDescription: "Every deal in the CRM, not only yours",
};

export type Messages = typeof en;

const zhCN: Messages = {
  report: "销售报表",
  reportDescription: "来自客户管理的赢单与输单",
  wonAmount: "赢单金额",
  winRate: "赢率",
  wonDeals: "赢单数",
  openDeals: "进行中",
  byCustomer: "按客户",
  byOwner: "按负责人",
  customer: "客户",
  owner: "负责人",
  won: "赢单",
  lost: "输单",
  open: "进行中",
  openInCrm: "在客户管理中打开",
  loadFailed: "加载失败",
  crmUnavailable: "客户管理暂时无法提供商机数据。请稍后重试，或联系管理员。",
  tryAgain: "请稍后重试。",
  errorCode: "错误码",
  retry: "重试",
  error: "出错了",
  empty: "暂无商机",
  company: "全公司",
  companyDescription: "客户管理中的全部商机，不限于你能看到的",
};

export function useT() {
  const locale = useGraftContext().locale ?? "en";
  const m: Messages = locale.startsWith("zh") ? zhCN : en;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "CNY", maximumFractionDigits: 0 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  return { ...m, locale, money: (n: number) => money.format(n), percent: (n: number | null) => (n === null ? "—" : percent.format(n)) };
}
