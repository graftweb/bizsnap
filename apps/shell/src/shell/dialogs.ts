import { useSyncExternalStore } from "react";
import type { ConfirmOptions } from "@bizsnap/sdk";
import type { PromptDialogOptions } from "../graft/graft-ui";
import type { PermissionPrompt, PromptAnswer } from "../graft/permissions";

/** A modal the Shell draws over everything, for an app or for itself. */
export type HostDialog =
  | { id: number; kind: "confirm"; appName?: string; options: ConfirmOptions; resolve: (v: boolean) => void }
  | { id: number; kind: "prompt"; appName?: string; options: PromptDialogOptions; resolve: (v: string | null) => void }
  | { id: number; kind: "permission"; appName: string; appIcon?: string; prompt: PermissionPrompt; resolve: (v: PromptAnswer) => void };

type NewDialog = HostDialog extends infer D ? (D extends HostDialog ? Omit<D, "id" | "resolve"> : never) : never;
type Answer<K extends HostDialog["kind"]> = Parameters<Extract<HostDialog, { kind: K }>["resolve"]>[0];

/** Dialogs wait in line: one at a time, in order. */
export class DialogQueue {
  #items: HostDialog[] = [];
  #next = 1;
  #listeners = new Set<() => void>();

  show<D extends NewDialog>(d: D): Promise<Answer<D["kind"]>> {
    return new Promise((resolve) => {
      this.#items = [...this.#items, { ...d, id: this.#next++, resolve } as unknown as HostDialog];
      this.#emit();
    });
  }

  answer(id: number, value: unknown): void {
    const d = this.#items.find((x) => x.id === id);
    if (!d) return;
    this.#items = this.#items.filter((x) => x !== d);
    (d.resolve as (v: unknown) => void)(value);
    this.#emit();
  }

  /** Answer every dialog with its refusal, such as at sign-out. */
  clear(): void {
    for (const d of this.#items) (d.resolve as (v: unknown) => void)(refusal(d));
    this.#items = [];
    this.#emit();
  }

  current = (): HostDialog | undefined => this.#items[0];

  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };

  #emit() {
    for (const fn of this.#listeners) fn();
  }
}

/** What a dialog answers when it is dismissed. */
export function refusal(d: HostDialog): unknown {
  return d.kind === "confirm" ? false : d.kind === "prompt" ? null : "deny";
}

export function useCurrentDialog(q: DialogQueue): HostDialog | undefined {
  return useSyncExternalStore(q.subscribe, q.current, q.current);
}
