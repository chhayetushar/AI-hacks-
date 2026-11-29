"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export function DemoButton({ className }: { className?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(false);

  async function handleDemo() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/demo", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: "Demo unavailable",
          description: data?.error?.message ?? "Please run database seed.",
        });
        return;
      }
      toast({
        type: "success",
        title: `Welcome, ${data.user.name}!`,
        description: "Signed into the pre-filled AI/ML student demo.",
      });
      router.push("/dashboard");
      router.refresh();
    } catch {
      toast({
        type: "error",
        title: "Network error",
        description: "Unable to sign into demo account.",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      onClick={handleDemo}
      disabled={loading}
      className={cn(className)}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Play className="h-4 w-4 text-[var(--secondary)]" />
      )}
      <span>Try demo student</span>
    </Button>
  );
}
