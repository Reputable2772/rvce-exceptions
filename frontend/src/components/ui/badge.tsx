import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase tabular-nums",
  {
    variants: {
      variant: {
        neutral: "border-[#2D2929] bg-[#232020] text-[#B2ACAD]",
        primary: "border-[#FF4571]/50 bg-[#461921] text-[#FAF7F7]",
        secondary: "border-[#28D5D1]/40 bg-[#28D5D1]/10 text-[#28D5D1]",
        success: "border-[#61DF84]/40 bg-[#61DF84]/10 text-[#61DF84]",
        warning: "border-[#FFC047]/40 bg-[#FFC047]/10 text-[#FFC047]",
        critical: "border-[#FF676F]/45 bg-[#FF676F]/15 text-[#FF676F]",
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
