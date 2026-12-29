import type { NotificationInfo } from "@bizsnap/sdk";
import { useSyncExternalStore } from "react";

const MAX = 50;

/** The notifications that arrived in this session, newest first, and how many are unread. */
export class NotificationStore {
  #items: NotificationInfo[] = [];
  #unread = 0;
  #listeners = new Set<() => void>();
  #snapshot = { items: this.#items, unread: 0 };

  /** Adds a notification; false when it was already there. */
  add(n: NotificationInfo): boolean {
    if (this.#items.some((x) => x.id === n.id)) return false;
    this.#items = [n, ...this.#items].slice(0, MAX);
    this.#unread = Math.min(MAX, this.#unread + 1);
    this.#emit();
    return true;
  }
  markRead(): void {
    if (this.#unread === 0) return;
    this.#unread = 0;
    this.#emit();
  }
  clear(): void {
    this.#items = [];
    this.#unread = 0;
    this.#emit();
  }
  snapshot = () => this.#snapshot;
  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };
  #emit() {
    this.#snapshot = { items: this.#items, unread: this.#unread };
    for (const fn of this.#listeners) fn();
  }
}

export function useNotifications(store: NotificationStore) {
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}
