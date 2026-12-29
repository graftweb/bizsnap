import { useGraftContext } from "@graftweb/react/app";

// Every text the user sees, per language. The Shell gives the user's language as app.context.locale.
const en = {
  orders: "Orders",
  ordersDescription: "Orders of all customers",
  newOrder: "New order",
  search: "Search orders",
  status: "Status",
  allStatuses: "All statuses",
  no: "No.",
  customer: "Customer",
  date: "Date",
  total: "Total",
  noOrders: "No orders",
  noOrdersHint: "Orders you create appear here.",
  approve: "Approve",
  delete: "Delete",
  deleteTitle: "Delete this order?",
  deleteDescription: "It cannot be restored.",
  deleted: "Order deleted",
  approved: "Order approved",
  viewCustomer: "View customer",
  details: "Details",
  lines: "Lines",
  notFound: "Order not found",
  back: "Back to orders",
  basics: "Basics",
  basicsHint: "Who the order is for.",
  note: "Note",
  cancel: "Cancel",
  save: "Save",
  created: "Order created",
  error: "Something went wrong",
  statuses: { draft: "Draft", pending: "Pending approval", approved: "Approved", rejected: "Rejected" },
};

export type Messages = typeof en;

const zhCN: Messages = {
  orders: "订单",
  ordersDescription: "所有客户的订单",
  newOrder: "新建订单",
  search: "搜索订单",
  status: "状态",
  allStatuses: "全部状态",
  no: "编号",
  customer: "客户",
  date: "日期",
  total: "金额",
  noOrders: "暂无订单",
  noOrdersHint: "新建的订单会显示在这里。",
  approve: "审批通过",
  delete: "删除",
  deleteTitle: "删除这个订单？",
  deleteDescription: "删除后无法恢复。",
  deleted: "订单已删除",
  approved: "订单已审批",
  viewCustomer: "查看客户",
  details: "详情",
  lines: "明细",
  notFound: "找不到这个订单",
  back: "返回订单",
  basics: "基本信息",
  basicsHint: "订单的客户与说明。",
  note: "备注",
  cancel: "取消",
  save: "保存",
  created: "订单已创建",
  error: "出错了",
  statuses: { draft: "草稿", pending: "待审批", approved: "已审批", rejected: "已驳回" },
};

export function useT(): Messages & { locale: string } {
  const locale = useGraftContext().locale ?? "en";
  const m: Messages = locale.startsWith("zh") ? zhCN : en;
  return { ...m, locale };
}
