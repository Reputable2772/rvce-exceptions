import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase tabular-nums",
  {
    variants: {
      variant: {
        neutral: "border-[#DCE4EE] bg-[#F4F7FB] text-[#52627A]",
        primary: "border-[#1769AA]/25 bg-[#E5F2FC] text-[#1769AA]",
        secondary: "border-[#1769AA]/25 bg-[#E5F2FC] text-[#12558C]",
        success: "border-[#159B72]/25 bg-[#159B72]/10 text-[#159B72]",
        warning: "border-[#E9A23B]/35 bg-[#E9A23B]/12 text-[#B87414]",
        critical: "border-[#E45B6B]/30 bg-[#E45B6B]/10 text-[#E45B6B]",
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
