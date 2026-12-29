// Sample data kept in memory. A real app keeps its data in its Rootstock backend (see the fullstack template).
import type { Tone } from "@bizsnap/ui/components";

export type OrderStatus = "draft" | "pending" | "approved" | "rejected";

export interface Order {
  id: string;
  no: string;
  customer: string;
  customerId: string;
  date: string;
  total: number;
  status: OrderStatus;
  note?: string;
}

export const STATUS_TONE: Record<OrderStatus, Tone> = { draft: "neutral", pending: "warning", approved: "success", rejected: "destructive" };

const customers = ["Acme", "Bolt Logistics", "Cobalt Foods", "Delta Retail", "Evergreen"];
const statuses: OrderStatus[] = ["draft", "pending", "approved", "rejected"];

let orders: Order[] = Array.from({ length: 42 }, (_, i) => ({
  id: String(i + 1),
  no: "SO-" + String(1001 + i),
  customer: customers[i % customers.length]!,
  customerId: "c" + ((i % customers.length) + 1),
  date: new Date(Date.UTC(2026, 11, 28 - i)).toISOString().slice(0, 10),
  total: Math.round(((i * 7919) % 50000) + 800) / 1,
  status: statuses[(i * 3) % 4]!,
}));

export function listOrders(query: { search?: string; status?: OrderStatus }): Order[] {
  const q = query.search?.trim().toLowerCase();
  return orders.filter((o) => (!q || o.no.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q)) && (!query.status || o.status === query.status));
}

export function getOrder(id: string): Order | undefined {
  return orders.find((o) => o.id === id);
}

export function createOrder(input: { customer: string; note?: string }): Order {
  const id = String(Math.max(0, ...orders.map((o) => Number(o.id))) + 1);
  const order: Order = { id, no: "SO-" + String(1000 + Number(id)), customer: input.customer, customerId: "new", date: new Date().toISOString().slice(0, 10), total: 0, status: "draft", ...(input.note ? { note: input.note } : {}) };
  orders = [order, ...orders];
  return order;
}

export function updateOrder(id: string, patch: Partial<Order>): void {
  orders = orders.map((o) => (o.id === id ? { ...o, ...patch } : o));
}

export function deleteOrder(id: string): void {
  orders = orders.filter((o) => o.id !== id);
}

export function money(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "CNY" }).format(n);
}
