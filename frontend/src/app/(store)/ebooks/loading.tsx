export default function EbooksLoading() {
  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <div className="h-9 w-40 animate-pulse rounded bg-muted" />
      <div className="mt-3 h-4 w-72 animate-pulse rounded bg-muted" />

      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="aspect-[2/3] animate-pulse bg-muted" />
            <div className="space-y-3 p-4">
              <div className="h-5 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-3 w-full animate-pulse rounded bg-muted" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
              <div className="h-8 w-full animate-pulse rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
