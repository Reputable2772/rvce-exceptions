import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase tabular-nums",
  {
    variants: {
      variant: {
        neutral: "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
        primary: "border-[var(--brand-primary)]/50 bg-[var(--brand-soft)] text-[var(--text-primary)]",
        secondary: "border-[var(--brand-tertiary)]/40 bg-[var(--brand-tertiary)]/10 text-[var(--brand-tertiary)]",
        success: "border-[var(--status-success)]/40 bg-[var(--status-success)]/10 text-[var(--status-success)]",
        warning: "border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 text-[var(--status-warning)]",
        critical: "border-[var(--status-danger)]/45 bg-[var(--status-danger)]/15 text-[var(--status-danger)]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
