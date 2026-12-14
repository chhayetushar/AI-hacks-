import Link from "next/link";
import { Compass, Home } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-4 py-12 text-[var(--foreground)]">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-4 p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--primary)]">
            <Compass className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--primary)]">
              404 — Page Not Found
            </p>
            <h1 className="mt-1 text-xl font-semibold">We couldn&apos;t find that page</h1>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              The route may have moved or does not exist. Head back to your dashboard or home page.
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-center">
            <Link href="/dashboard" className={buttonVariants({ size: "sm" })}>
              <Home className="h-4 w-4" />
              Go to Dashboard
            </Link>
            <Link href="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Home
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
