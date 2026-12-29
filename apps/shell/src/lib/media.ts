import { useSyncExternalStore } from "react";

/** Whether a media query matches, following changes. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (fn) => {
      const mq = matchMedia(query);
      mq.addEventListener("change", fn);
      return () => mq.removeEventListener("change", fn);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

/** The layout's breakpoints. */
export const WIDE = "(min-width: 1280px)";
export const TABLET = "(min-width: 768px)";
