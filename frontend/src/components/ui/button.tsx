import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[6px] text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-[#FF4571] focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-45 active:translate-y-[0.5px] cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-[#FF4571] text-[#280A0F] font-semibold hover:bg-[#ff5c83]",
        secondary:
          "bg-[#232020] text-[#FAF7F7] border border-[#2D2929] hover:bg-[#2d2929]",
        outline:
          "border border-[#2D2929] bg-[#1B1919] text-[#FAF7F7] hover:bg-[#232020] hover:border-[#461921]",
        ghost:
          "bg-transparent text-[#B2ACAD] hover:bg-[#232020] hover:text-[#FAF7F7]",
        critical:
          "bg-[#461921] text-[#FF676F] border border-[#FF676F]/40 hover:bg-[#FF676F]/20",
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
    if (asChild) {
      return (
        <Slot
          ref={ref}
          className={cn(buttonVariants({ variant, size }), className)}
          {...props}
        >
          {children}
        </Slot>
      );
    }

    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || isLoading}
        {...props}
      >
        {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);
Button.displayName = "Button";
