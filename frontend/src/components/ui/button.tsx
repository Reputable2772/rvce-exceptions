import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-[#1769AA] focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-45 active:translate-y-[0.5px] cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-[#1769AA] text-white font-semibold shadow-xs hover:bg-[#12558C]",
        secondary:
          "bg-[#E8EEF6] text-[#172338] border border-[#DCE4EE] hover:bg-[#DCE4EE]/80",
        outline:
          "border border-[#DCE4EE] bg-white text-[#172338] shadow-2xs hover:bg-[#F4F7FB] hover:border-[#A8B3C2]",
        ghost:
          "bg-transparent text-[#52627A] hover:bg-[#E8EEF6] hover:text-[#172338]",
        critical:
          "bg-[#E45B6B]/10 text-[#E45B6B] border border-[#E45B6B]/30 hover:bg-[#E45B6B]/15",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-9 px-4 text-sm",
        lg: "h-10 px-5 text-sm",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, isLoading = false, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || isLoading}
        {...props}
      >
        {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {children}
      </Comp>
    );
  },
);
Button.displayName = "Button";
