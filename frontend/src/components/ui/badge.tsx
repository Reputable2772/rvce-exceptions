import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase tabular-nums",
  {
    variants: {
      variant: {
        neutral: "border-[#DCE6F2] bg-[#F8FBFF] text-[#5F7390]",
        primary: "border-[#0877D1]/25 bg-[#E4F1FF] text-[#0877D1]",
        secondary: "border-[#8666D9]/25 bg-[#8666D9]/10 text-[#8666D9]",
        success: "border-[#0FA879]/25 bg-[#0FA879]/10 text-[#0FA879]",
        warning: "border-[#F2A23A]/35 bg-[#F2A23A]/12 text-[#B87414]",
        critical: "border-[#F05265]/30 bg-[#F05265]/10 text-[#F05265]",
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
