import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        className={cn(
          "flex h-9 w-full rounded-[6px] border border-[#2D2929] bg-[#232020] px-3 py-1.5 text-xs text-[#FAF7F7] placeholder:text-[#8A8384] transition-colors focus-visible:border-[#FF4571] focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#1B1919] disabled:text-[#666061]",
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
        "flex min-h-[96px] w-full rounded-[6px] border border-[#2D2929] bg-[#232020] px-3 py-2 text-xs text-[#FAF7F7] placeholder:text-[#8A8384] transition-colors focus-visible:border-[#FF4571] focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#1B1919] disabled:text-[#666061]",
        className,
      )}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";
