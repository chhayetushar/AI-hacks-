export default function AppLoading() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <div className="h-7 w-48 animate-pulse rounded-md bg-[var(--muted)]" />
        <div className="h-4 w-72 animate-pulse rounded-md bg-[var(--muted)]" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--card)]"
          />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--card)]" />
    </div>
  );
}
