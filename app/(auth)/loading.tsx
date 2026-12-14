export default function AuthLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-4 py-12">
      <div className="w-full max-w-md space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-6">
        <div className="mx-auto h-8 w-40 animate-pulse rounded-md bg-[var(--muted)]" />
        <div className="h-10 w-full animate-pulse rounded-md bg-[var(--muted)]" />
        <div className="h-10 w-full animate-pulse rounded-md bg-[var(--muted)]" />
        <div className="h-10 w-full animate-pulse rounded-md bg-[var(--muted)]" />
      </div>
    </div>
  );
}
