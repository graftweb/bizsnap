import type { NotificationInfo } from "@bizsnap/sdk";
import { useSyncExternalStore } from "react";
import type { InboxItem, InboxPage } from "../api/types";

const PAGE = 20;

/** Where the inbox lives (the backend's inbox API). */
export interface InboxSource {
  inbox(opts?: { limit?: number; cursor?: string }): Promise<InboxPage>;
  markRead(ids: string[] | "all"): Promise<void>;
  deleteNotification(id: string): Promise<void>;
}

export interface InboxSnapshot {
  items: InboxItem[];
  unread: number;
  /** More older notifications to load. */
  more: boolean;
  /** The inbox could not be loaded: only what arrived in this session is shown. */
  offline: boolean;
}

/**
 * The user's inbox for the bell: the first page from the backend, the notifications pushed since, newest first, and
 * the unread count. Changes show at once and are sent to the backend behind.
 */
export class NotificationStore {
  #items: InboxItem[] = [];
  #unread = 0;
  #cursor: string | undefined;
  #offline = false;
  #listeners = new Set<() => void>();
  #snapshot: InboxSnapshot = { items: [], unread: 0, more: false, offline: false };

  constructor(private readonly source: InboxSource) {}

  /** (Re)loads the first page; pushed notifications that are not on it yet stay. */
  async load(): Promise<void> {
    try {
      const page = await this.source.inbox({ limit: PAGE });
      const ids = new Set(page.items.map((n) => n.id));
      const newer = this.#items.filter((n) => !ids.has(n.id) && !n.read && page.items.every((p) => p.createdAt <= n.createdAt));
      this.#items = [...newer, ...page.items];
      this.#unread = page.unread + newer.length;
      this.#cursor = page.cursor;
      this.#offline = false;
    } catch (e) {
      console.warn("bizsnap: the inbox is out of reach", e);
      this.#offline = true;
    }
    this.#emit();
  }

  async loadMore(): Promise<void> {
    if (!this.#cursor) return;
    const page = await this.source.inbox({ limit: PAGE, cursor: this.#cursor });
    const ids = new Set(this.#items.map((n) => n.id));
    this.#items = [...this.#items, ...page.items.filter((n) => !ids.has(n.id))];
    this.#cursor = page.cursor;
    this.#emit();
  }

  /** Adds a pushed notification; false when it was already there. */
  add(n: NotificationInfo, level = "info"): boolean {
    if (this.#items.some((x) => x.id === n.id)) return false;
    this.#items = [{ ...n, level, read: false }, ...this.#items];
    this.#unread++;
    this.#emit();
    return true;
  }

  markRead(id: string): void {
    const n = this.#items.find((x) => x.id === id);
    if (!n || n.read) return;
    this.#items = this.#items.map((x) => (x.id === id ? { ...x, read: true } : x));
    this.#unread = Math.max(0, this.#unread - 1);
    this.#emit();
    this.#send(this.source.markRead([id]));
  }

  markAllRead(): void {
    if (this.#unread === 0) return;
    this.#items = this.#items.map((x) => (x.read ? x : { ...x, read: true }));
    this.#unread = 0;
    this.#emit();
    this.#send(this.source.markRead("all"));
  }

  remove(id: string): void {
    const n = this.#items.find((x) => x.id === id);
    if (!n) return;
    this.#items = this.#items.filter((x) => x.id !== id);
    if (!n.read) this.#unread = Math.max(0, this.#unread - 1);
    this.#emit();
    this.#send(this.source.deleteNotification(id));
  }

  snapshot = () => this.#snapshot;
  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };

  #send(p: Promise<void>) {
    // What the backend missed comes back right with the next load.
    p.catch((e: unknown) => console.warn("bizsnap: the inbox change was not saved", e));
  }
  #emit() {
    this.#snapshot = { items: this.#items, unread: this.#unread, more: this.#cursor !== undefined, offline: this.#offline };
    for (const fn of this.#listeners) fn();
  }
}

export function useNotifications(store: NotificationStore) {
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}
