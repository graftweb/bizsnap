import { Toaster as Sonner, type ToasterProps } from "sonner";

/** The Shell's toasts (bizsnap.ui.toast), in the theme's popover colours. */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="top-right"
      closeButton
      style={{ "--normal-bg": "var(--popover)", "--normal-text": "var(--popover-foreground)", "--normal-border": "var(--border)" } as React.CSSProperties}
      {...props}
    />
  );
}
