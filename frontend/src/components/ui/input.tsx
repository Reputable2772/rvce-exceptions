import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        className={cn(
          "flex h-9 w-full rounded-lg border border-[#DCE4EE] bg-white px-3 py-1.5 text-xs text-[#172338] placeholder:text-[#8290A3] transition-colors focus-visible:border-[#1769AA] focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#F4F7FB] disabled:text-[#A8B3C2]",
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      className={cn(
        "flex min-h-[96px] w-full rounded-lg border border-[#DCE4EE] bg-white px-3 py-2 text-xs text-[#172338] placeholder:text-[#8290A3] transition-colors focus-visible:border-[#1769AA] focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#F4F7FB] disabled:text-[#A8B3C2]",
        className,
      )}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";
