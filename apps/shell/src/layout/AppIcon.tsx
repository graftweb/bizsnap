import { cn } from "../lib/utils";

/** An app's or shortcut's icon: its image, else its first letter. */
export function AppIcon({ src, name, className }: { src?: string | undefined; name: string; className?: string }) {
  if (src) return <img src={src} alt="" className={cn("size-5 shrink-0 rounded-sm object-contain", className)} />;
  return (
    <span aria-hidden className={cn("flex size-5 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-[11px] font-semibold uppercase text-primary", className)}>
      {name.trim().charAt(0) || "?"}
    </span>
  );
}
