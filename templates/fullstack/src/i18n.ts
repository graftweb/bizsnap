import { useGraftContext } from "@graftweb/react/app";

// Every text the user sees, per language. The Shell gives the user's language as app.context.locale.
const en = {
  inventory: "Inventory",
  inventoryDescription: "Items and their stock",
  search: "Search items",
  sku: "SKU",
  name: "Name",
  onHand: "On hand",
  stock: "Stock",
  minLevel: "Minimum",
  low: "Low",
  ok: "OK",
  noItems: "No items",
  noItemsHint: "Items appear here when they are added to the backend.",
  loadFailed: "Could not load",
  retry: "Retry",
  back: "Back to inventory",
  notFound: "Item not found",
  adjust: "Correct stock",
  adjustHint: "A positive number adds stock, a negative one removes it.",
  delta: "Change",
  reason: "Reason",
  cancel: "Cancel",
  save: "Save",
  adjusted: "Stock corrected",
  stockShort: "Not enough stock for that",
  movements: "Movements",
  noMovements: "No movements yet",
  at: "When",
  by: "By",
  requestRestock: "Ask to restock",
  restockRequested: "The owner was asked to restock",
  noOwner: "This item has no owner to ask",
  error: "Something went wrong",
};

export type Messages = typeof en;

const zhCN: Messages = {
  inventory: "库存",
  inventoryDescription: "物料及其库存",
  search: "搜索物料",
  sku: "物料编码",
  name: "名称",
  onHand: "现存量",
  stock: "库存情况",
  minLevel: "最低库存",
  low: "不足",
  ok: "正常",
  noItems: "暂无物料",
  noItemsHint: "后端添加的物料会显示在这里。",
  loadFailed: "加载失败",
  retry: "重试",
  back: "返回库存",
  notFound: "找不到这个物料",
  adjust: "调整库存",
  adjustHint: "正数为增加，负数为减少。",
  delta: "调整数量",
  reason: "原因",
  cancel: "取消",
  save: "保存",
  adjusted: "库存已调整",
  stockShort: "库存不足，无法调整",
  movements: "库存变动",
  noMovements: "暂无变动",
  at: "时间",
  by: "操作人",
  requestRestock: "请求补货",
  restockRequested: "已通知负责人补货",
  noOwner: "这个物料没有负责人",
  error: "出错了",
};

export function useT(): Messages & { locale: string } {
  const locale = useGraftContext().locale ?? "en";
  const m: Messages = locale.startsWith("zh") ? zhCN : en;
  return { ...m, locale };
}
