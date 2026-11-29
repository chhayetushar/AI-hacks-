import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-[var(--accent)] text-[var(--accent-foreground)]",
        primary:
          "border-transparent bg-[var(--primary)] text-[var(--primary-foreground)]",
        secondary:
          "border-[var(--border)] bg-[var(--muted)] text-[var(--foreground)]",
        success:
          "border-[var(--primary)]/30 bg-[var(--accent)] text-[var(--accent-foreground)]",
        warning:
          "border-[var(--border)] bg-[var(--muted)] text-[var(--foreground)]",
        destructive:
          "border-[var(--foreground)]/30 bg-[var(--muted)] text-[var(--foreground)]",
        outline: "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
