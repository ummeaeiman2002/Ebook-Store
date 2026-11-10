export default function StoreLoading() {
  return (
    <main
      id="main-content"
      aria-busy="true"
      aria-live="polite"
      className="mx-auto w-full max-w-6xl space-y-6 px-4 py-12 sm:px-6"
    >
      <span className="sr-only">Loading page</span>
      <div className="h-8 w-48 animate-pulse rounded-md bg-muted" />
      <div className="h-4 w-full max-w-xl animate-pulse rounded-md bg-muted" />
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="h-64 animate-pulse rounded-xl border border-border bg-muted/60"
          />
        ))}
      </div>
    </main>
  );
}
