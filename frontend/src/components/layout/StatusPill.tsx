import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type SemanticTone = "neutral" | "primary" | "secondary" | "success" | "warning" | "critical";

interface StatusPillProps {
  label: string;
  tone?: SemanticTone;
  tooltip?: string;
  showDot?: boolean;
  className?: string;
}

const DOT_COLORS: Record<SemanticTone, string> = {
  neutral: "bg-[#8290A3]",
  primary: "bg-[#1769AA]",
  secondary: "bg-[#12558C]",
  success: "bg-[#159B72]",
  warning: "bg-[#E9A23B]",
  critical: "bg-[#E45B6B]",
};

export function StatusPill({
  label,
  tone = "neutral",
  tooltip,
  showDot = true,
  className,
}: StatusPillProps) {
  const pill = (
    <Badge variant={tone} className={cn("select-none", className)}>
      {showDot && <span className={cn("h-1.5 w-1.5 rounded-full", DOT_COLORS[tone])} aria-hidden="true" />}
      <span>{label}</span>
    </Badge>
  );

  if (!tooltip) return pill;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help">{pill}</span>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
