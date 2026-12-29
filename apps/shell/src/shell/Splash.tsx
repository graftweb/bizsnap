export function Splash({ error }: { error?: string }) {
  return (
    <div className="flex h-full items-center justify-center p-6" role="status">
      {error ? (
        <div className="max-w-md text-center">
          <p className="text-base font-medium">BizSnap</p>
          <p className="mt-2 text-sm text-muted-foreground">{error}</p>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-muted-foreground">
          <span className="size-2 animate-pulse rounded-full bg-current" />
          <span className="text-sm">BizSnap</span>
        </div>
      )}
    </div>
  );
}
