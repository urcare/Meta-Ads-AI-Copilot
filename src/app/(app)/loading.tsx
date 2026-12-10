/**
 * Shown instantly while the next page renders on the server, so navigation
 * responds the moment a link is tapped.
 */
export default function Loading() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 md:px-8 md:py-8" aria-busy="true" aria-label="Loading">
      <div className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-accent-soft">
        <div className="h-full w-1/3 animate-loading-bar bg-accent" />
      </div>
      <div className="animate-pulse">
        <div className="h-6 w-48 rounded-md bg-subtle" />
        <div className="mt-3 h-4 w-80 max-w-full rounded-md bg-subtle" />
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="rounded-lg border border-line bg-surface p-4 shadow-card">
              <div className="h-4 w-32 rounded bg-subtle" />
              <div className="mt-5 flex flex-col gap-4">
                {[0, 1, 2].map((j) => (
                  <div key={j} className="flex items-center gap-3">
                    <div className="size-8 shrink-0 rounded-md bg-subtle" />
                    <div className="flex-1">
                      <div className="h-3.5 w-2/3 rounded bg-subtle" />
                      <div className="mt-2 h-3 w-1/2 rounded bg-subtle" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
