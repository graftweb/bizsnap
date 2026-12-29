import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useGraft } from "@graftweb/react/app";
import { LocaleContext } from "./lib/texts.js";
import { applyTheme, type Theme, type ThemeMode } from "./theme.js";

const ModeContext = createContext<ThemeMode>("light");

/** Whether a key press is one of the Shell's global shortcuts (⌘K / Ctrl+K: search). */
export function isShellShortcut(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">): boolean {
  return e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey;
}

export interface BizSnapProviderProps {
  children: ReactNode;
  /**
   * Pass the Shell's global shortcuts on while the app has the focus (the Shell sees no key presses then).
   * Default true.
   */
  shortcuts?: boolean;
}

/**
 * Applies the Shell's theme (Graft's context.theme) and language (context.locale, to <html lang> and the components'
 * own texts) to the app's document and keeps them in step, passes the document title and the Shell's shortcuts on.
 * Put it inside GraftProvider, around the app.
 */
export function BizSnapProvider({ children, shortcuts = true }: BizSnapProviderProps) {
  const app = useGraft();
  const [mode, setMode] = useState<ThemeMode>(() => applyTheme(app.context.theme as Theme | undefined));
  const [locale, setLocale] = useState<string | undefined>(() => app.context.locale);
  useLayoutEffect(() => {
    setMode(applyTheme(app.context.theme as Theme | undefined));
    setLocale(app.context.locale);
    return app.onContext((c) => {
      setMode(applyTheme(c.theme as Theme | undefined));
      setLocale(c.locale);
    });
  }, [app]);
  useLayoutEffect(() => {
    if (locale) document.documentElement.lang = locale;
  }, [locale]);

  // The Shell shows the app's title (browser tab, phone title bar), but Graft's route binding mirrors only
  // app.setTitle: pass document.title on, so that PageHeader's documentTitle reaches the Shell.
  useEffect(() => {
    let last = "";
    const send = () => {
      const title = document.title;
      if (title && title !== last) app.setTitle((last = title));
    };
    send();
    const observer = new MutationObserver(send);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [app]);

  useEffect(() => {
    if (!shortcuts) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isShellShortcut(e)) return;
      e.preventDefault();
      const key = { key: e.key.toLowerCase(), metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey };
      app.call("host", "bizsnap.ui.shortcut", key).catch(() => {});
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [app, shortcuts]);

  return (
    <ModeContext.Provider value={mode}>
      <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
    </ModeContext.Provider>
  );
}

/** The current theme mode, for code that draws with colours itself (charts, canvases). */
export function useThemeMode(): ThemeMode {
  return useContext(ModeContext);
}
