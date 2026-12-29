import { useRemote } from "@graftweb/react/app";
import { Nav, Ui } from "@bizsnap/sdk";

/** The Shell's methods this app uses: navigation to other apps, toasts and confirmations drawn by the Shell. */
export function useShell() {
  return { nav: useRemote("host", Nav), ui: useRemote("host", Ui) };
}
