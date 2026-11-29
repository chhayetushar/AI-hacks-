"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DemoButton } from "@/components/auth/demo-button";
import { useToast } from "@/components/ui/toast";

export default function SignupPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not create account.");
        return;
      }
      toast({
        type: "success",
        title: "Account created!",
        description: "Let's set up your profile in 6 quick steps.",
      });
      router.push("/onboarding");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <Link href="/" className="inline-flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <span className="text-xl font-semibold">PathFinder AI</span>
          </Link>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Create your student account</CardTitle>
            <CardDescription>
              Start your structured career discovery and personalised learning plan.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <DemoButton className="w-full" />

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[var(--border)]" />
              <span className="mx-3 shrink text-xs text-[var(--muted-foreground)]">
                or register with email
              </span>
              <div className="flex-grow border-t border-[var(--border)]" />
            </div>

            <form onSubmit={onSubmit} className="space-y-4">
              <div>
                <label htmlFor="name" className="mb-1.5 block text-xs font-medium">
                  Full Name
                </label>
                <Input
                  id="name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  autoComplete="name"
                />
              </div>

              <div>
                <label htmlFor="email" className="mb-1.5 block text-xs font-medium">
                  Email
                </label>
                <Input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="aarav@college.edu"
                  autoComplete="email"
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-1.5 block text-xs font-medium">
                  Password (min 8 characters)
                </label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-[var(--foreground)]/30 bg-[var(--muted)] p-3 text-xs text-[var(--foreground)]"
                >
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Create account</span>
              </Button>
            </form>

            <p className="text-center text-xs text-[var(--muted-foreground)]">
              Already have an account?{" "}
              <Link href="/login" className="font-medium text-[var(--primary)] hover:underline">
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
