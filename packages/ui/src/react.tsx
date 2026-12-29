import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { useGraft } from "@graftweb/react/app";
import { applyTheme, type Theme, type ThemeMode } from "./theme.js";

const ModeContext = createContext<ThemeMode>("light");

/**
 * Applies the Shell's theme (Graft's context.theme) to the app's document and keeps it in step. Put it inside
 * GraftProvider, around the app.
 */
export function BizSnapProvider({ children }: { children: ReactNode }) {
  const app = useGraft();
  const [mode, setMode] = useState<ThemeMode>(() => applyTheme(app.context.theme as Theme | undefined));
  useLayoutEffect(() => {
    setMode(applyTheme(app.context.theme as Theme | undefined));
    return app.onContext((c) => setMode(applyTheme(c.theme as Theme | undefined)));
  }, [app]);
  return <ModeContext.Provider value={mode}>{children}</ModeContext.Provider>;
}

/** The current theme mode, for code that draws with colours itself (charts, canvases). */
export function useThemeMode(): ThemeMode {
  return useContext(ModeContext);
}
