export default function AdminLoading() {
  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className="space-y-6"
    >
      <span className="sr-only">Loading admin page</span>
      <div className="h-7 w-40 animate-pulse rounded-md bg-muted" />
      <div className="h-4 w-full max-w-sm animate-pulse rounded-md bg-muted" />
      <div className="h-32 animate-pulse rounded-xl border border-border bg-card" />
      <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
    </div>
  );
}
